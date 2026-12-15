'use strict'

/**
 * parser-co 文献智能解析云对象
 *
 * 闭环：上传 PDF（前端先传云存储）-> 创建解析任务 -> 下载 -> 逐页文本提取
 *      -> 章节识别 -> DeepSeek 结构化提取（A 基本信息 ~ I 原文溯源）
 *      -> 写 literature / literature_content / literature_chunks -> 更新任务
 *
 * 设计原则：
 *  - 所有提取内容必须来自原始论文，缺失标记 null / “未报告”，不确定标记“待人工核验”
 *  - 区分作者明确陈述（isAuthorStated=true）与 AI 方法学解释
 *  - 保留页码、章节、原文片段作为溯源依据
 *  - 长任务异步化，支持定时 worker 续跑、取消、重试；前端可轮询
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const MAX_PDF_SIZE = 50 * 1024 * 1024 // 50MB
const MAX_AI_CHARS = 48000 // 单次送入模型的最大字符数（deepseek-chat 上下文内的安全值）

let pdfParseLib = null
function getPdfParse() {
	if (pdfParseLib) return pdfParseLib
	try {
		pdfParseLib = require('pdf-parse/lib/pdf-parse.js')
	} catch (e) {
		pdfParseLib = require('pdf-parse')
	}
	return pdfParseLib
}

// 注意：本地云函数调试运行时（HBuilderX 7000 端口）会把云对象方法摘出后以
// d.apply(请求上下文, 参数) 调用，此时方法内 this 指向请求上下文而非云对象，
// 导致 this._runByWorker / this._extractPdf 等内部方法为 undefined。
// 因此用模块级 self 持有云对象，内部互调统一走 self._xxx，兼容本地调试与正式云端。
const self = {
	/**
	 * 浏览器 H5 端专用：前端把 PDF 读成 base64 经云对象上传，
	 * 云函数用服务端 SDK 写入云存储，绕开浏览器直传云存储的 CORS 限制。
	 * 成功后返回 fileID，前端再调 createParseTask。
	 */
	async uploadFileBase64(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { fileName, fileBase64, cloudPath } = params
			if (!fileBase64) throw new mr.BizError('文件内容为空', 'MISSING_FILE')
			const name = String(fileName || 'paper.pdf')
			if (!/\.pdf$/i.test(name)) throw new mr.BizError('目前仅支持 PDF 格式论文', 'UNSUPPORTED_FILE')
			const buffer = Buffer.from(String(fileBase64).replace(/^data:.*;base64,/, ''), 'base64')
			if (!buffer.length) throw new mr.BizError('文件解析失败或为空', 'EMPTY_FILE')
			if (buffer.length > MAX_PDF_SIZE) throw new mr.BizError('PDF 文件不能超过 50MB', 'FILE_TOO_LARGE')
			const safeName = name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
			const targetPath =
				cloudPath || `medresearch/literature/${auth.uid}_${Date.now()}_${safeName}`
			const up = await uniCloud.uploadFile({ cloudPath: targetPath, fileContent: buffer })
			return { fileID: up.fileID, size: buffer.length, cloudPath: targetPath }
		})
	},

	/** 创建解析任务（前端已完成云存储上传，传入 fileID） */
	async createParseTask(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { fileID, fileName, fileSize } = params
			if (!fileID) throw new mr.BizError('缺少文件 fileID', 'MISSING_FILE')
			const name = String(fileName || '').toLowerCase()
			if (!name.endsWith('.pdf')) {
				throw new mr.BizError('目前仅支持 PDF 格式论文', 'UNSUPPORTED_FILE')
			}
			if (fileSize && fileSize > MAX_PDF_SIZE) {
				throw new mr.BizError('PDF 文件不能超过 50MB', 'FILE_TOO_LARGE')
			}

			const now = mr.now()
			const litRes = await db.collection('literature').add({
				user_id: auth.uid,
				title: String(fileName || '未命名文献').replace(/\.pdf$/i, ''),
				authors: [],
				year: '',
				journal: '',
				doi: '',
				abstract: '',
				keywords: [],
				field: '',
				category: '',
				tags: [],
				favorite: false,
				file_id: fileID,
				file_name: fileName || '',
				file_size: fileSize || 0,
				page_count: 0,
				parse_status: 'pending',
				parse_progress: 0,
				error_message: '',
				content_id: '',
				created_at: now,
				updated_at: now
			})
			const literatureId = litRes.id

			const task = await mr.createTask(db, {
				userId: auth.uid,
				taskType: 'literature_parse',
				bizId: literatureId,
				title: `解析论文：${fileName || ''}`,
				payload: { fileID, fileName, fileSize, literatureId },
				idempotencyKey: `parse_${auth.uid}_${fileID}`
			})

			// 立即触发一次执行（不阻塞返回；失败由定时 worker 兜底续跑）
			self._runByWorker({ taskId: task.task_id }).catch((e) => {
				console.warn('[parser-co] immediate run failed:', e.message)
			})

			return { taskId: task.task_id, literatureId, status: task.status }
		})
	},

	/** 前端主动执行/续跑（鉴权） */
	async runTask(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			return self._executeTask(task)
		})
	},

	/**
	 * 定时 task-worker 云函数的公开入口（云函数间 importObject 调用）。
	 * 必须携带服务端内部令牌，前端无法获取该令牌。
	 */
	async workerRun(params = {}) {
		await mr.assertWorkerToken(db, params._workerToken)
		return self._runByWorker(params)
	},

	/** 定时 worker / 云函数间调用入口（下划线方法不对前端暴露） */
	async _runByWorker(params = {}) {
		const task = await mr.getTask(db, params.taskId, null)
		return self._executeTask(task)
	},

	async getTask(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			return mr.getTask(db, params.taskId, auth.uid)
		})
	},

	async listTasks(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			return mr.listTasks(db, auth.uid, {
				taskType: 'literature_parse',
				page: params.page,
				pageSize: params.pageSize
			})
		})
	},

	async cancel(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			if ([mr.STATUS.COMPLETED, mr.STATUS.CANCELLED].includes(task.status)) {
				throw new mr.BizError('当前任务不可取消', 'INVALID_STATE')
			}
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.CANCELLED,
				current_step: '用户已取消'
			})
			if (task.biz_id) {
				await db
					.collection('literature')
					.doc(task.biz_id)
					.update({ parse_status: 'failed', error_message: '用户取消解析', updated_at: mr.now() })
			}
			return { success: true }
		})
	},

	/** 重置失败/中断任务并重新执行 */
	async resume(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.PENDING,
				progress: 0,
				current_step: '等待重新执行',
				error_message: '',
				retry_count: (task.retry_count || 0) + 1,
				heartbeat_at: mr.now()
			})
			self._runByWorker({ taskId: task.task_id }).catch(() => {})
			return { success: true, taskId: task.task_id }
		})
	},

	/**
	 * 按文献 ID 重新解析（用于 ai_degraded / 已完成但需用新 Key 重跑 AI 结构化的场景）。
	 * 前端详情页只持有 literatureId，故在此按 biz_id 找到该用户最近一次解析任务并重置重跑。
	 * 复用 resume 的状态重置与 _executeTask 全流程，归属校验由 requireAuth + user_id 过滤保证。
	 */
	async reparse(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const literatureId = String(params.literatureId || '').trim()
			if (!literatureId) throw new mr.BizError('缺少文献 ID', 'MISSING_LITERATURE')

			// 校验文献归属
			const litRes = await db.collection('literature').doc(literatureId).get()
			const literature = litRes.data && litRes.data[0]
			mr.assertOwner(literature, auth.uid)

			// 找该文献最近一次解析任务（仅本人）
			const taskRes = await db
				.collection('analysis_tasks')
				.where({ user_id: auth.uid, task_type: 'literature_parse', biz_id: literatureId })
				.orderBy('created_at', 'desc')
				.limit(1)
				.get()
			const task = taskRes.data && taskRes.data[0]
			if (!task) throw new mr.BizError('未找到该文献的解析任务，请重新上传论文', 'TASK_NOT_FOUND')

			// 重置为待执行并立即触发（与 resume 一致）
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.PENDING,
				progress: 0,
				current_step: '等待重新解析',
				error_message: '',
				retry_count: (task.retry_count || 0) + 1,
				heartbeat_at: mr.now()
			})
			// 文献主记录先回到解析中，前端轮询可即时看到进度
			await db
				.collection('literature')
				.doc(literatureId)
				.update({
					parse_status: 'pending',
					parse_progress: 0,
					error_message: '',
					updated_at: mr.now()
				})
			self._runByWorker({ taskId: task.task_id }).catch((e) => {
				console.warn('[parser-co] reparse immediate run failed:', e && e.message)
			})
			return { success: true, taskId: task.task_id, literatureId }
		})
	},

	/** 获取解析结果（含 A-I 全部板块） */
	async getResult(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const literatureId = params.literatureId
			const litRes = await db.collection('literature').doc(literatureId).get()
			const literature = litRes.data && litRes.data[0]
			mr.assertOwner(literature, auth.uid)
			let content = null
			if (literature.content_id) {
				const cRes = await db.collection('literature_content').doc(literature.content_id).get()
				content = cRes.data && cRes.data[0]
			}
			const chunkCount = await db
				.collection('literature_chunks')
				.where({ literature_id: literatureId })
				.count()
			return { literature, content, chunkCount: chunkCount.total }
		})
	},

	/* ================= 内部执行流程 ================= */

	async _executeTask(task) {
		const taskId = task.task_id
		const literatureId = task.biz_id
		try {
			// 取消检查
			const fresh = await mr.getTask(db, taskId, null)
			if (fresh.status === mr.STATUS.CANCELLED) return { cancelled: true }

			await mr.heartbeat(db, taskId, 5, '正在下载论文文件')
			const fileID = task.payload && task.payload.fileID
			if (!fileID) throw new mr.BizError('任务缺少文件信息', 'BAD_TASK')

			// 1. 下载 PDF（阿里云云函数返回 fileContent Buffer）
			const dl = await uniCloud.downloadFile({ fileID })
			const buffer = dl.fileContent || dl.content
			if (!buffer || !buffer.length) throw new Error('PDF 文件下载失败或内容为空')

			// 2. 逐页提取文本
			await mr.heartbeat(db, taskId, 18, '正在提取 PDF 文本与页码')
			const { fullText, pageTexts, pageCount } = await self._extractPdf(buffer)
			if (!fullText || fullText.trim().length < 200) {
				throw new Error('未能从 PDF 中提取到有效文本，可能是扫描件/图片型 PDF（需 OCR，将在后续版本支持）')
			}

			// 3. 章节识别 + 构造带页码标注的文本
			await mr.heartbeat(db, taskId, 32, '正在识别论文章节结构')
			const sections = self._detectSections(fullText)
			const annotated = self._buildAnnotatedText(pageTexts)
			const aiText = annotated.length > MAX_AI_CHARS ? annotated.slice(0, MAX_AI_CHARS) : annotated
			const truncated = annotated.length > MAX_AI_CHARS

			// 4. AI 结构化提取（未配置 Key / AI 接口失败时降级：保留原文文本与规则关键词，不使整单失败）
			await mr.heartbeat(db, taskId, 45, 'AI 正在提取研究方法、实验数据与统计方法')
			let extraction = null
			let aiDegraded = false
			let aiError = ''
			try {
				extraction = await self._callExtractionAi({
					aiText,
					sections,
					pageCount,
					truncated,
					fileName: task.payload.fileName,
					uid: task.user_id
				})
			} catch (aiErr) {
				aiDegraded = true
				aiError = aiErr?.message || 'AI 提取失败'
				console.warn('[parser-co] AI 提取降级，保留文本与规则关键词:', aiError)
				extraction = {}
			}

			// 5. 保存结构化结果
			await mr.heartbeat(db, taskId, 82, '正在保存结构化解析结果与原文溯源')
			const now = mr.now()
			const b = extraction.basic || {}
			const contentDoc = {
				literature_id: literatureId,
				user_id: task.user_id,
				basic: b,
				background: extraction.background || {},
				methods: extraction.methods || {},
				data: extraction.data || {},
				stats: Array.isArray(extraction.stats) ? extraction.stats : [],
				results: extraction.results || {},
				critique: extraction.critique || {},
				evidence: Array.isArray(extraction.evidence) ? extraction.evidence : [],
				extraction_notes:
					extraction.extractionNotes ||
					(aiDegraded
						? 'AI 结构化提取未完成（' + aiError + '）；已保留原文文本与规则关键词，配置 DeepSeek API Key 后可重新解析获得完整结构化结果。'
						: ''),
				ai_degraded: aiDegraded,
				ai_error: aiError,
				full_text: fullText,
				text_truncated: truncated,
				total_chars: annotated.length,
				used_chars: aiText.length,
				page_count: pageCount,
				model: extraction._model || '',
				created_at: now,
				updated_at: now
			}
			const contentAdd = await db.collection('literature_content').add(contentDoc)

			// 6. 保存文本块（供全文检索与后续 RAG）
			await self._saveChunks(task.user_id, literatureId, pageTexts, sections)

			// 7. 更新文献主记录
			// 关键词：规则提取（显式关键词行 / 医学词典 / 词频，离线可用）与 AI 关键词合并去重
			const keywordResult = mr.keywords.extractKeywords({
				title: b.title || task.payload.fileName || '',
				abstract: b.abstract || '',
				text: fullText,
				aiKeywords: Array.isArray(b.keywords) ? b.keywords : [],
				topN: 15
			})
			await db
				.collection('literature')
				.doc(literatureId)
				.update({
					title: b.title || task.payload.fileName || '未命名文献',
					authors: Array.isArray(b.authors) ? b.authors : [],
					year: b.year || '',
					journal: b.journal || '',
					doi: b.doi || '',
					abstract: b.abstract || '',
					keywords: keywordResult.words,
					field: b.field || '',
					page_count: pageCount,
					content_id: contentAdd.id,
					parse_status: aiDegraded ? 'ai_degraded' : 'completed',
					parse_progress: 100,
					error_message: aiDegraded ? aiError : '',
					updated_at: now
				})

			await mr.updateTask(db, taskId, {
				status: mr.STATUS.COMPLETED,
				progress: 100,
				current_step: aiDegraded ? '文本解析完成（AI 结构化待配置 Key）' : '解析完成',
				result_id: contentAdd.id,
				ai_degraded: aiDegraded
			})
			return { success: true, literatureId, contentId: contentAdd.id, aiDegraded }
		} catch (err) {
			console.error('[parser-co] execute failed:', err)
			const message = err?.message || '解析失败'
			await mr.updateTask(db, taskId, {
				status: mr.STATUS.FAILED,
				current_step: '解析失败',
				error_message: message,
				progress: 0
			})
			try {
				await db
					.collection('literature')
					.doc(literatureId)
					.update({ parse_status: 'failed', error_message: message, updated_at: mr.now() })
			} catch (e) {}
			throw err
		}
	},

	async _extractPdf(buffer) {
		const pdfParse = getPdfParse()
		const pageTexts = []
		const options = {
			pagerender: function (pageData) {
				return pageData
					.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
					.then((tc) => {
						let lastY = null
						let text = ''
						for (const item of tc.items) {
							if (lastY === null || Math.abs(item.transform[5] - lastY) < 2) {
								text += item.str
							} else {
								text += '\n' + item.str
							}
							lastY = item.transform[5]
						}
						pageTexts.push(text)
						return text
					})
			}
		}
		const data = await pdfParse(buffer, options)
		return {
			fullText: data.text || pageTexts.join('\n'),
			pageTexts,
			pageCount: data.numpages || pageTexts.length
		}
	},

	_detectSections(text) {
		const patterns = [
			{ key: 'abstract', re: /(^|\n)\s*(Abstract|摘要)\s*[:：]?/i },
			{ key: 'introduction', re: /(^|\n)\s*(1\.?\s*)?(Introduction|引言|前言|研究背景)\s*[:：]?/i },
			{ key: 'methods', re: /(^|\n)\s*(\d+\.?\s*)?(Materials?\s*and\s*Methods|Methods|方法|研究方法|材料与方法)\s*[:：]?/i },
			{ key: 'results', re: /(^|\n)\s*(\d+\.?\s*)?(Results|结果)\s*[:：]?/i },
			{ key: 'discussion', re: /(^|\n)\s*(\d+\.?\s*)?(Discussion|讨论)\s*[:：]?/i },
			{ key: 'conclusion', re: /(^|\n)\s*(\d+\.?\s*)?(Conclusions?|结论)\s*[:：]?/i }
		]
		const sections = []
		for (const p of patterns) {
			const m = text.match(p.re)
			if (m && m.index !== undefined) {
				sections.push({ key: p.key, title: m[0].trim(), start: m.index })
			}
		}
		sections.sort((a, b) => a.start - b.start)
		sections.forEach((s, i) => {
			s.end = i + 1 < sections.length ? sections[i + 1].start : text.length
			s.text = text.slice(s.start, s.end).slice(0, 12000)
		})
		return sections
	},

	_buildAnnotatedText(pageTexts) {
		return pageTexts
			.map((t, i) => `\n【第 ${i + 1} 页】\n${String(t || '').trim()}`)
			.join('\n')
			.replace(/\n{3,}/g, '\n\n')
	},

	async _saveChunks(userId, literatureId, pageTexts, sections) {
		try {
			const chunks = []
			// 优先按章节切块，每块控制在 6000 字符内
			if (sections && sections.length) {
				for (const s of sections) {
					const text = s.text || ''
					for (let i = 0; i < text.length; i += 6000) {
						chunks.push({
							user_id: userId,
							literature_id: literatureId,
							section: s.key,
							page: '',
							text: text.slice(i, i + 6000),
							embedding_status: 'pending',
							created_at: mr.now()
						})
					}
				}
			} else {
				pageTexts.forEach((t, i) => {
					if (t && t.trim()) {
						chunks.push({
							user_id: userId,
							literature_id: literatureId,
							section: 'page',
							page: i + 1,
							text: t.slice(0, 6000),
							embedding_status: 'pending',
							created_at: mr.now()
						})
					}
				})
			}
			// 分批写入，避免单次 add 数据过大
			for (let i = 0; i < chunks.length; i += 20) {
				await db.collection('literature_chunks').add(chunks.slice(i, i + 20))
			}
		} catch (e) {
			console.warn('[parser-co] save chunks failed:', e.message)
		}
	},

	async _callExtractionAi({ aiText, sections, pageCount, truncated, fileName, uid }) {
		const sectionList = sections.map((s) => `${s.key}@${s.start}`).join(', ')
		const systemPrompt = `你是一名严谨的医学科研论文分析专家，精通临床研究设计、流行病学与生物统计学。
你的任务是从用户提供的医学论文原文中提取结构化信息。必须严格遵守：
1. 所有内容必须来自论文原文，严禁编造、推测或补全论文未报告的数据。
2. 论文未报告的字段一律输出 null；无法准确识别的数值输出字符串"待人工核验"，并在 extractionNotes 说明。
3. 保留原始单位与统计表达（如 mean±SD、median(IQR)、95%CI、OR/HR/RR/AUC 原值）。
4. 统计方法解释（原理、适用数据、为何使用、局限）属于 AI 方法学解释，必须在对应条目设置 isAuthorStated=false；只有作者在原文明确说明的内容才设为 true。
5. critique 中必须区分 authorDisclosedLimitations（作者明确披露的局限）与 aiPotentialLimitations（AI 基于方法学提出的潜在局限）。
6. evidence 数组尽量给出原文片段 quote、所属章节 section、页码 page（依据文本中的【第 N 页】标记），用于溯源。
7. 只输出一个合法 JSON 对象，不要输出 markdown 代码块或任何解释文字。`

		const userPrompt = `论文文件名：${fileName || '未知'}
总页数：${pageCount}
${truncated ? '注意：论文较长，以下为前 48000 字符（可能未覆盖全文），请仅基于所给文本提取，并在 extractionNotes 中注明"文本截断，后半部分未覆盖"。' : '以下为论文全文（含页码标记）。'}
识别到的章节位置：${sectionList || '未识别到标准章节标题'}

论文原文：
"""
${aiText}
"""

请输出符合以下结构的 JSON（字段缺失用 null，数组无内容用 []）：
{
  "basic": {"title":"","authors":[],"year":"","journal":"","doi":"","abstract":"","keywords":[],"field":"","language":""},
  "background": {"background":"","gap":"","problem":"","hypothesis":"","objective":""},
  "methods": {
    "studyType":"","design":"","population":"","sampleSize":"",
    "inclusionCriteria":[],"exclusionCriteria":[],"grouping":"","dataSource":"",
    "procedure":"","indicators":[],"dataCollection":"","preprocessing":"",
    "equipment":"","software":"","statisticalMethods":[],
    "methodSummary":"用清晰中文总结研究方法"
  },
  "data": {
    "totalSampleSize":"","groupSampleSizes":[],"groups":[],
    "primaryIndicators":[],"secondaryIndicators":[],
    "metrics":[{"indicator":"","group":"","mean":"","sd":"","median":"","iqr":"","pValue":"","ci":"","or":"","hr":"","rr":"","auc":"","sensitivity":"","specificity":"","rawExpression":"","source":"","page":"","table":""}],
    "tables":[{"tableNo":"","title":"","headers":[],"rows":[[]],"page":""}]
  },
  "stats": [
    {"method":"","principle":"","applicableData":"","whyUsed":"","variables":"","resultMeaning":"","limitations":"","isAuthorStated":false,"source":""}
  ],
  "results": {"primary":"","secondary":"","keyFindings":[],"groupDifferences":"","correlations":"","modelPerformance":"","conclusion":"","limitations":[],"futureDirections":[]},
  "critique": {
    "designReasonable":"","sampleSizeAdequate":"","selectionBias":"","confounding":"",
    "dataReliability":"","statsReasonable":"","overfitting":"","clinicalSignificance":"",
    "conclusionOverreach":"","weaknesses":[],
    "authorDisclosedLimitations":[],"aiPotentialLimitations":[]
  },
  "evidence": [{"section":"","page":"","quote":"","relatedField":""}],
  "extractionNotes": ""
}`

		const result = await mr.ai.chatJson({
			db,
			uid,
			messages: [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: userPrompt }
			],
			temperature: 0.1,
			// 全文结构化需输出八大板块的完整 JSON（指标/统计方法/证据较多时可达 13K+ tokens），
			// 8000 会在 finish_reason=length 处截断导致 JSON 不完整（Unexpected end of JSON input）。
			// DeepSeek 现行模型 max_tokens 上限远高于此，16000 可覆盖绝大多数论文；超长论文仍可能截断，
			// 届时 chatJson 会自动修复重试一次，必要时再做分段提取。
			maxTokens: 16000,
			cacheKey: `parse_${mr.sha256(aiText.slice(0, 2000))}`,
			timeoutMs: 115000
		})
		const data = result.data || {}
		data._model = result.model || ''
		return data
	}
}

module.exports = self
