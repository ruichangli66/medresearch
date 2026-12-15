'use strict'

/**
 * ai-co AI 科研助手云对象
 * - 多轮对话（ai_conversations），优先使用当前选中的文献/数据/分析结果作为上下文
 * - 统一模型接口（mr.ai），服务端调用 DeepSeek，前端不持有 Key
 * - 模型配置状态查询、服务端保存 Key
 * - 科研报告异步生成（report_generate 任务）
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const SYSTEM_PROMPT = `你是 MedResearch AI 平台的医学科研助手，服务于医学科研人员、医学生与课题组。
你的职责：解释医学论文、研究设计与统计方法，解读真实统计结果，给出数据分析建议，辅助撰写科研报告。

必须遵守的原则：
1. 严格区分四类信息并在回答中明确标注：【论文原文事实】【真实统计结果】【AI 分析建议】【未经验证的推测】。
2. 不得编造论文中不存在的数据、样本量、P 值、AUC、OR/HR 等；不得编造用户数据中不存在的字段或统计结果。
3. 统计数字只能来自系统提供的真实结果；没有真实结果时，明确说明"尚未计算"，不得虚构。
4. 相关性不等于因果关系；统计学显著不等于临床意义，回答中需提示这一点。
5. 当用户数据条件不满足某方法前提时，必须明确指出并给出替代方案，不得机械套用论文方法。
6. 引用论文内容时，尽量标注来源（标题/章节/页码）。
7. 回答使用清晰的中文，结构分明，必要时使用表格或分点；涉及医学结论时保持审慎，不替代临床决策。`

const self = {
	/** 发送对话消息 */
	async chat(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const message = String(params.message || '').trim()
			if (!message) throw new mr.BizError('消息不能为空', 'EMPTY_MESSAGE')
			const context = params.context || {}

			// 1. 加载或创建会话
			let conversationId = params.conversationId
			let conversation
			if (conversationId) {
				const cRes = await db.collection('ai_conversations').doc(conversationId).get()
				conversation = cRes.data && cRes.data[0]
				mr.assertOwner(conversation, auth.uid)
			}
			if (!conversation) {
				const now = mr.now()
				const addRes = await db.collection('ai_conversations').add({
					user_id: auth.uid,
					title: message.slice(0, 24) || '新的科研对话',
					messages: [],
					context: {
						literatureIds: context.literatureIds || [],
						datasetId: context.datasetId || '',
						resultId: context.resultId || ''
					},
					model: '',
					created_at: now,
					updated_at: now
				})
				conversationId = addRes.id
				conversation = { _id: conversationId, messages: [], context: {} }
			}

			// 2. 组装上下文（文献/数据/结果）
			const contextBlock = await self._buildContextBlock(auth.uid, context)

			// 3. 组装消息：系统提示 + 上下文 + 最近历史 + 新消息
			const history = (conversation.messages || []).slice(-10).map((m) => ({
				role: m.role,
				content: m.content
			}))
			const messages = [
				{ role: 'system', content: SYSTEM_PROMPT },
				...(contextBlock ? [{ role: 'system', content: contextBlock }] : []),
				...history,
				{ role: 'user', content: message }
			]

			// 4. 调用模型（使用当前登录用户自己的 Key）
			const ai = await mr.ai.chat({
				db,
				uid: auth.uid,
				messages,
				temperature: 0.3,
				maxTokens: 3000,
				cacheKey: `chat_${mr.sha256(conversationId + message.slice(0, 100))}`
			})

			// 5. 持久化对话
			const now = mr.now()
			const newMessages = [
				...(conversation.messages || []),
				{ role: 'user', content: message, created_at: now },
				{ role: 'assistant', content: ai.content, model: ai.model, usage: ai.usage, created_at: now }
			]
			await db.collection('ai_conversations').doc(conversationId).update({
				messages: newMessages,
				model: ai.model,
				context: {
					literatureIds: context.literatureIds || conversation.context?.literatureIds || [],
					datasetId: context.datasetId || conversation.context?.datasetId || '',
					resultId: context.resultId || conversation.context?.resultId || ''
				},
				updated_at: now
			})

			return {
				conversationId,
				reply: ai.content,
				model: ai.model,
				usage: ai.usage,
				cached: !!ai.cached
			}
		})
	},

	async listConversations() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db
				.collection('ai_conversations')
				.where({ user_id: auth.uid })
				.orderBy('updated_at', 'desc')
				.limit(50)
				.get()
			return res.data.map((c) => ({
				_id: c._id,
				title: c.title,
				model: c.model,
				messageCount: (c.messages || []).length,
				updated_at: c.updated_at,
				created_at: c.created_at
			}))
		})
	},

	async getConversation(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('ai_conversations').doc(params.conversationId).get()
			const conv = res.data && res.data[0]
			mr.assertOwner(conv, auth.uid)
			return conv
		})
	},

	async deleteConversation(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('ai_conversations').doc(params.conversationId).get()
			const conv = res.data && res.data[0]
			mr.assertOwner(conv, auth.uid)
			await db.collection('ai_conversations').doc(params.conversationId).remove()
			return { success: true }
		})
	},

	async renameConversation(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('ai_conversations').doc(params.conversationId).get()
			const conv = res.data && res.data[0]
			mr.assertOwner(conv, auth.uid)
			await db
				.collection('ai_conversations')
				.doc(params.conversationId)
				.update({ title: String(params.title || '').slice(0, 40), updated_at: mr.now() })
			return { success: true }
		})
	},

	async getModelStatus() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.optionalAuth(clientInfo, db)
			// 多用户：返回当前登录用户自己的 Key 配置状态；未登录返回未配置
			const status = await mr.getAiStatus(db, auth ? auth.uid : '')
			return { ...status, authenticated: !!auth }
		})
	},

	async saveApiKey(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const apiKey = String(params.apiKey || '').trim()
			if (!/^sk-[A-Za-z0-9\-_]{16,}$/.test(apiKey)) {
				throw new mr.BizError('API Key 格式不正确（应以 sk- 开头）', 'INVALID_API_KEY')
			}
			const now = mr.now()
			// 多用户隔离：保存到当前用户自己的 users.ai_api_key，不再写全局 config
			await db.collection('users').doc(auth.uid).update({
				ai_api_key: apiKey,
				ai_api_key_updated_at: now,
				updated_at: now
			})
			return { saved: true, maskedKey: mr.maskKey(apiKey), scope: 'user' }
		})
	},

	/** 生成科研报告（异步任务） */
	async generateReport(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { type = 'literature', literatureId, datasetId, resultId, title } = params
			const task = await mr.createTask(db, {
				userId: auth.uid,
				taskType: 'report_generate',
				bizId: literatureId || datasetId || resultId || '',
				title: title || '生成科研报告',
				payload: { type, literatureId, datasetId, resultId, title }
			})
			self._runReportWorker({ taskId: task.task_id }).catch(() => {})
			return { taskId: task.task_id }
		})
	},

	/** 定时 task-worker 云函数的公开入口（需服务端内部令牌） */
	async workerRun(params = {}) {
		await mr.assertWorkerToken(db, params._workerToken)
		return self._runByWorker(params)
	},

	async _runByWorker(params = {}) {
		return self._runReportWorker(params)
	},

	async _runReportWorker(params = {}) {
		const task = await mr.getTask(db, params.taskId, null)
		try {
			await mr.heartbeat(db, task.task_id, 20, '正在汇总文献与数据')
			const p = task.payload || {}
			const source = await self._collectReportSource(task.user_id, p)
			await mr.heartbeat(db, task.task_id, 55, 'AI 正在撰写报告')
			const ai = await mr.ai.chat({
				db,
				uid: task.user_id,
				messages: [
					{ role: 'system', content: '你是医学科研报告撰写专家。基于提供的真实材料撰写结构完整、表述严谨的中文科研报告，不得编造材料中不存在的数据；缺失部分明确标注"待补充"。使用 Markdown 格式，包含：摘要、研究背景与目的、研究方法、研究数据与统计结果、结果解读、研究局限、结论与建议、参考文献来源。' },
					{ role: 'user', content: `报告标题：${p.title || source.title || '科研分析报告'}\n材料：\n${source.text}` }
				],
				temperature: 0.25,
				maxTokens: 6000,
				timeoutMs: 110000,
				cacheKey: `report_${task.task_id}`
			})
			await mr.heartbeat(db, task.task_id, 85, '正在保存报告文件')
			const now = mr.now()
			const markdown = ai.content
			const html = self._markdownToSimpleHtml(markdown)
			const reportAdd = await db.collection('reports').add({
				user_id: task.user_id,
				title: p.title || source.title || '科研分析报告',
				type: p.type || 'literature',
				source_refs: { literatureId: p.literatureId || '', datasetId: p.datasetId || '', resultId: p.resultId || '' },
				content_markdown: markdown,
				content_html: html,
				file_id: '',
				format: 'md',
				status: 'completed',
				model: ai.model,
				created_at: now,
				updated_at: now
			})
			// 上传 Markdown 文件到云存储
			try {
				const up = await uniCloud.uploadFile({
					cloudPath: `medresearch/reports/${reportAdd.id}.md`,
					fileContent: Buffer.from(markdown, 'utf8')
				})
				await db.collection('reports').doc(reportAdd.id).update({ file_id: up.fileID })
			} catch (e) {}
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.COMPLETED,
				progress: 100,
				current_step: '报告生成完成',
				result_id: reportAdd.id
			})
			return { reportId: reportAdd.id }
		} catch (err) {
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.FAILED,
				current_step: '报告生成失败',
				error_message: err.message
			})
			throw err
		}
	},

	async _collectReportSource(uid, p) {
		const parts = []
		let title = ''
		if (p.literatureId) {
			const litRes = await db.collection('literature').doc(p.literatureId).get()
			const lit = litRes.data && litRes.data[0]
			if (lit && lit.user_id === uid) {
				title = lit.title
				let content = null
				if (lit.content_id) {
					const cRes = await db.collection('literature_content').doc(lit.content_id).get()
					content = cRes.data && cRes.data[0]
				}
				parts.push('【文献信息】' + JSON.stringify({
					basic: content?.basic || {},
					background: content?.background || {},
					methods: content?.methods || {},
					data: content?.data || {},
					stats: content?.stats || [],
					results: content?.results || {},
					critique: content?.critique || {}
				}, null, 2))
			}
		}
		if (p.datasetId) {
			const dsRes = await db.collection('datasets').doc(p.datasetId).get()
			const ds = dsRes.data && dsRes.data[0]
			if (ds && ds.user_id === uid) {
				parts.push('【数据集】' + JSON.stringify({
					name: ds.name,
					row_count: ds.row_count,
					columns: ds.columns,
					quality_report: ds.quality_report
				}, null, 2))
			}
		}
		if (p.resultId) {
			const rRes = await db.collection('analysis_results').doc(p.resultId).get()
			const r = rRes.data && rRes.data[0]
			if (r && r.user_id === uid) {
				parts.push('【统计结果】' + JSON.stringify(r, null, 2))
			}
		}
		return { title, text: parts.join('\n\n').slice(0, 40000) }
	},

	async _buildContextBlock(uid, context) {
		const blocks = []
		if (context.literatureIds && context.literatureIds.length) {
			const ids = context.literatureIds.slice(0, 3)
			for (const id of ids) {
				const litRes = await db.collection('literature').doc(id).get()
				const lit = litRes.data && litRes.data[0]
				if (lit && lit.user_id === uid) {
					let content = null
					if (lit.content_id) {
						const cRes = await db.collection('literature_content').doc(lit.content_id).get()
						content = cRes.data && cRes.data[0]
					}
					blocks.push(
						`【当前选中文献】${lit.title}\n` +
						`研究方法：${content?.methods?.methodSummary || '未解析'}\n` +
						`统计方法：${(content?.stats || []).map((s) => s.method).join('、') || '无'}\n` +
						`主要指标：${(content?.methods?.indicators || []).join('、') || '无'}\n` +
						`结论：${content?.results?.conclusion || '无'}`
					)
				}
			}
		}
		if (context.datasetId) {
			const dsRes = await db.collection('datasets').doc(context.datasetId).get()
			const ds = dsRes.data && dsRes.data[0]
			if (ds && ds.user_id === uid) {
				blocks.push(
					`【当前选中数据集】${ds.name}（${ds.row_count} 行 × ${ds.column_count} 列）\n` +
					`字段：${(ds.columns || []).map((c) => `${c.name}(${c.type})`).join('、')}\n` +
					`质量评分：${ds.quality_report?.score ?? '未检查'}`
				)
			}
		}
		if (context.resultId) {
			const rRes = await db.collection('analysis_results').doc(context.resultId).get()
			const r = rRes.data && rRes.data[0]
			if (r && r.user_id === uid) {
				blocks.push(
					`【当前统计结果】${r.method_label}：统计量=${r.statistic}，P=${r.p_value}，CI=${JSON.stringify(r.ci)}，样本=${JSON.stringify(r.sample_size)}`
				)
			}
		}
		return blocks.join('\n\n')
	},

	_markdownToSimpleHtml(md) {
		// 轻量 Markdown -> HTML（标题/加粗/列表/表格/段落），供报告页直接渲染
		const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		const lines = String(md || '').split('\n')
		const html = []
		let inList = false
		for (const raw of lines) {
			const line = raw.trim()
			if (/^#{1,6}\s/.test(line)) {
				if (inList) { html.push('</ul>'); inList = false }
				const level = line.match(/^#+/)[0].length
				html.push(`<h${level}>${escape(line.replace(/^#+\s/, ''))}</h${level}>`)
			} else if (/^[-*]\s/.test(line)) {
				if (!inList) { html.push('<ul>'); inList = true }
				html.push(`<li>${escape(line.replace(/^[-*]\s/, ''))}</li>`)
			} else if (/^\d+\.\s/.test(line)) {
				if (!inList) { html.push('<ul>'); inList = true }
				html.push(`<li>${escape(line.replace(/^\d+\.\s/, ''))}</li>`)
			} else if (line === '') {
				if (inList) { html.push('</ul>'); inList = false }
			} else {
				if (inList) { html.push('</ul>'); inList = false }
				html.push(`<p>${escape(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`)
			}
		}
		if (inList) html.push('</ul>')
		return html.join('\n')
	}
}

module.exports = self
