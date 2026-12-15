'use strict'

/**
 * analysis-co 统计分析云对象
 *
 * 计算架构（双引擎，均为真实数学计算，AI 不生成统计数字）：
 *  1. 主引擎：本地 Python 统计服务（Pandas/SciPy/Statsmodels/Lifelines），
 *     前端直连计算后调用 saveResult 入库；
 *  2. 兜底引擎：本云对象内置 mr.stats（零依赖），Python 服务不可用时可直接 runTask。
 *
 * 另提供：分析前提检查、AI 结果解读、文献×数据联合分析。
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const METHOD_LABELS = {
	independent_t: '独立样本 t 检验',
	paired_t: '配对样本 t 检验',
	anova: '单因素方差分析',
	chi_square: '卡方检验',
	fisher: 'Fisher 精确检验',
	mannwhitney: 'Mann-Whitney U 检验',
	wilcoxon: 'Wilcoxon 符号秩检验',
	pearson: 'Pearson 相关分析',
	spearman: 'Spearman 相关分析'
}

const self = {
	/** 创建分析任务（前端随后调用 Python 计算并 saveResult，或调用 runTask 走云端引擎） */
	async createTask(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { datasetId, method, variables = {}, options = {} } = params
			if (!datasetId) throw new mr.BizError('缺少数据集 ID', 'MISSING_DATASET')
			if (!METHOD_LABELS[method]) throw new mr.BizError('暂不支持的统计方法：' + method, 'UNSUPPORTED_METHOD')
			const ds = await self._getDataset(datasetId, auth.uid)
			const task = await mr.createTask(db, {
				userId: auth.uid,
				taskType: 'statistics',
				bizId: datasetId,
				title: `${METHOD_LABELS[method]} · ${ds.name}`,
				payload: { datasetId, method, variables, options, datasetName: ds.name },
				idempotencyKey: `stat_${auth.uid}_${datasetId}_${method}_${JSON.stringify(variables)}`
			})
			return { taskId: task.task_id, status: task.status, methodLabel: METHOD_LABELS[method] }
		})
	},

	/** 云端兜底引擎直接执行（Python 服务不可用时） */
	async runTask(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			return self._executeTask(task)
		})
	},

	/** 前端 Python 服务计算完成后，提交真实结果入库 */
	async saveResult(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { taskId, result, engine = 'python' } = params
			const task = await mr.getTask(db, taskId, auth.uid)
			if (!result || typeof result !== 'object') throw new mr.BizError('缺少统计结果', 'BAD_RESULT')
			const saved = await self._persistResult(task, result, engine)
			await mr.updateTask(db, taskId, {
				status: mr.STATUS.COMPLETED,
				progress: 100,
				current_step: '分析完成',
				result_id: saved._id
			})
			return { resultId: saved._id }
		})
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
				taskType: 'statistics',
				page: params.page,
				pageSize: params.pageSize
			})
		})
	},

	async getResult(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('analysis_results').doc(params.resultId).get()
			const result = res.data && res.data[0]
			mr.assertOwner(result, auth.uid)
			return result
		})
	},

	async listResults(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const where = { user_id: auth.uid }
			if (params.datasetId) where.dataset_id = params.datasetId
			const res = await db
				.collection('analysis_results')
				.where(where)
				.orderBy('created_at', 'desc')
				.limit(50)
				.get()
			return res.data
		})
	},

	/** 分析前提检查（样本量/缺失/方差齐性/分布） */
	async checkAssumptions(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getDataset(params.datasetId, auth.uid)
			const data = await self._loadData(ds)
			const { method, variables = {} } = params
			const extracted = self._extractArrays(data.rows, method, variables)
			const assumptions = self._buildAssumptions(method, extracted)
			return { method, methodLabel: METHOD_LABELS[method], assumptions }
		})
	},

	/** AI 解读统计结果（数字以真实结果为准，AI 只做解释，不得改写） */
	async explain(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('analysis_results').doc(params.resultId).get()
			const result = res.data && res.data[0]
			mr.assertOwner(result, auth.uid)

			const systemPrompt = `你是严谨的医学统计学家。请基于用户提供的【真实统计结果 JSON】进行中文解读。
要求：
1. 只能引用 JSON 中已有的统计量与 P 值，严禁编造或修改任何数字；
2. 说明检验方法、样本量、统计量、P 值、置信区间的含义；
3. 解释统计学意义与临床意义的区别，相关不等于因果；
4. 指出该方法的适用前提是否满足、可能的局限与后续建议；
5. 明确区分"统计结果事实"与"AI 解释建议"；
6. 输出结构：结论概述 / 结果解读 / 前提与局限 / 临床与研究建议。`
			const userPrompt = `统计方法：${result.method_label || result.method}
变量：${JSON.stringify(result.variables || {})}
真实结果：
${JSON.stringify({
	statistic: result.statistic,
	pValue: result.p_value,
	ci: result.ci,
	sampleSize: result.sample_size,
	assumptions: result.assumptions,
	interpretation: result.interpretation
}, null, 2)}`

			const ai = await mr.ai.chat({
				db,
				uid: auth.uid,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userPrompt }
				],
				temperature: 0.2,
				maxTokens: 2500,
				cacheKey: `explain_${params.resultId}`
			})
			await db.collection('analysis_results').doc(result._id).update({
				ai_explanation: ai.content,
				ai_model: ai.model,
				updated_at: mr.now()
			})
			return { aiExplanation: ai.content, model: ai.model }
		})
	},

	/**
	 * AI 解读数据规律与特点。
	 * 规律/画像由本地 Python 服务真实计算后由前端传入，云端只做 AI 编排；
	 * AI 只能引用其中已有统计量，不得编造数字。
	 */
	async explainPatterns(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { datasetId, profile, patterns, summary, fileName } = params
			if (!profile || !Array.isArray(patterns)) {
				throw new mr.BizError('缺少数据画像或规律结果', 'MISSING_PATTERNS')
			}
			// 若数据集在云端有登记则校验归属；本地 Python 数据集可能未登记，不阻断（AI 仅解读聚合结果）
			if (datasetId) {
				try {
					await self._getDataset(datasetId, auth.uid)
				} catch (e) {}
			}

			const systemPrompt = `你是严谨的医学统计学家与科研数据分析师。用户提供了由本地统计服务对实验数据自动扫描得到的【真实数据画像与客观规律】（分布、相关、组间差异、分类关联、缺失、异常值）。请据此撰写中文“数据特点与规律解读”。
要求：
1. 只能引用输入中已有的统计量、P 值、相关系数与计数，严禁编造或修改任何数字；
2. 先概括数据特点（规模、变量类型、缺失、分组平衡、分布形态），再逐条解读有意义的规律（相关 / 组间差异 / 关联），说明其医学或科研含义；
3. 强调相关不等于因果、自动扫描未做多重比较校正、探索性结果需进一步验证；
4. 指出数据质量风险（缺失 / 异常 / 样本量 / 分组不均衡）与后续建议（合适的统计方法、需要补充的分析）；
5. 明确区分“数据事实”与“AI 解读建议”；
6. 结构：一、数据特点；二、主要规律与含义；三、风险与局限；四、下一步分析建议。使用 Markdown，条理清晰，1200 字以内。`

			const slimPatterns = patterns.slice(0, 40).map((p) => ({
				type: p.type,
				level: p.level,
				title: p.title,
				detail: p.detail,
				metrics: p.metrics
			}))
			const userPrompt = `数据集：${fileName || datasetId || '未命名'}
数据画像：${JSON.stringify({
				rowCount: profile.rowCount,
				columnCount: profile.columnCount,
				numericCount: profile.numericCount,
				categoricalCount: profile.categoricalCount,
				missingRate: profile.missingRate,
				duplicateRows: profile.duplicateRows,
				qualityScore: profile.qualityScore,
				groupBalance: profile.groupBalance
			}, null, 2)}
规则摘要：${summary || ''}
客观规律（共 ${patterns.length} 条，以下为前 ${slimPatterns.length} 条）：
${JSON.stringify(slimPatterns, null, 2)}`

			const cacheKey = `patterns_${auth.uid}_${mr.sha256(
				JSON.stringify({ d: datasetId || '', n: patterns.length, t: patterns.slice(0, 40).map((x) => x.title) })
			)}`
			const ai = await mr.ai.chat({
				db,
				uid: auth.uid,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userPrompt }
				],
				temperature: 0.3,
				maxTokens: 3000,
				cacheKey
			})
			return { aiExplanation: ai.content, model: ai.model }
		})
	},

	/** 文献 × 数据 联合分析：变量匹配 + 方法适用性 + 推荐步骤 */
	async jointAnalyze(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { literatureId, datasetId } = params
			if (!literatureId || !datasetId) throw new mr.BizError('请同时选择文献与数据集', 'MISSING_PARAMS')

			const litRes = await db.collection('literature').doc(literatureId).get()
			const literature = litRes.data && litRes.data[0]
			mr.assertOwner(literature, auth.uid)
			let content = null
			if (literature.content_id) {
				const cRes = await db.collection('literature_content').doc(literature.content_id).get()
				content = cRes.data && cRes.data[0]
			}
			const ds = await self._getDataset(datasetId, auth.uid)

			const systemPrompt = `你是医学科研方法学专家。用户要把一篇论文的研究设计与自己的实验数据做联合分析。
请严格基于提供的【论文结构化信息】与【用户数据字段/质量信息】判断，禁止机械照搬论文方法。
要求：
1. 逐项匹配论文实验指标与用户数据字段，给出匹配程度（完全匹配/部分匹配/未匹配）与依据；
2. 判断论文使用的统计方法是否适用于当前数据（样本量、数据类型、分布、分组、前提条件），不满足时明确提示；
3. 给出可执行的推荐分析步骤（含方法选择理由）；
4. 列出需要向用户确认的问题（如分组定义、缺失处理、结局类型）；
5. 明确区分论文事实、数据事实与 AI 建议，不编造用户数据中不存在的字段或结果。
只输出一个合法 JSON 对象，不要 markdown 代码块。`

			const userPrompt = `【论文基本信息】
标题：${literature.title}
研究方法摘要：${content?.methods?.methodSummary || '（未解析）'}
研究类型/设计：${content?.methods?.studyType || ''} / ${content?.methods?.design || ''}
样本量：${content?.methods?.sampleSize || ''}
分组：${content?.methods?.grouping || ''}
主要指标：${JSON.stringify(content?.methods?.indicators || [])}
论文统计方法：${JSON.stringify((content?.stats || []).map((s) => ({ method: s.method, variables: s.variables, whyUsed: s.whyUsed })))}
论文实验数据指标：${JSON.stringify((content?.data?.metrics || []).map((m) => ({ indicator: m.indicator, group: m.group, raw: m.rawExpression })))}

【用户数据集】
名称：${ds.name}
规模：${ds.row_count} 行 × ${ds.column_count} 列
字段：${JSON.stringify((ds.columns || []).map((c) => ({ name: c.name, type: c.type, missingRate: c.missing_rate, unique: c.unique_count, top: c.top_values })))}
质量报告：${JSON.stringify(ds.quality_report || {})}`

			const ai = await mr.ai.chatJson({
				db,
				uid: auth.uid,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userPrompt }
				],
				temperature: 0.2,
				maxTokens: 5000,
				cacheKey: `joint_${literatureId}_${datasetId}`
			})
			const result = ai.data || {}
			// 保存联合分析记录
			const addRes = await db.collection('analysis_results').add({
				user_id: auth.uid,
				task_id: '',
				dataset_id: datasetId,
				literature_id: literatureId,
				type: 'joint_analysis',
				method: 'joint_analysis',
				method_label: '文献数据联合分析',
				variables: { literatureId, datasetId },
				joint_result: result,
				engine: 'ai',
				created_at: mr.now()
			})
			return { resultId: addRes.id, ...result }
		})
	},

	/* ================= 内部方法 ================= */

	/** 定时 task-worker 云函数的公开入口（需服务端内部令牌） */
	async workerRun(params = {}) {
		await mr.assertWorkerToken(db, params._workerToken)
		return self._runByWorker(params)
	},

	async _runByWorker(params = {}) {
		const task = await mr.getTask(db, params.taskId, null)
		return self._executeTask(task)
	},

	async _getDataset(datasetId, uid) {
		const res = await db.collection('datasets').doc(datasetId).get()
		const ds = res.data && res.data[0]
		mr.assertOwner(ds, uid)
		return ds
	},

	async _loadData(ds) {
		if (!ds.data_file_id) throw new mr.BizError('数据集尚未解析完成', 'DATA_NOT_READY')
		const dl = await uniCloud.downloadFile({ fileID: ds.data_file_id })
		const buffer = dl.fileContent || dl.content
		return JSON.parse(buffer.toString('utf8'))
	},

	_extractArrays(rows, method, variables) {
		const col = (name) => rows.map((r) => r[name])
		switch (method) {
			case 'independent_t':
			case 'mannwhitney': {
				const { groupColumn, valueColumn, group1, group2 } = variables
				const g1 = rows.filter((r) => String(r[groupColumn]) === String(group1)).map((r) => Number(r[valueColumn])).filter((v) => !Number.isNaN(v))
				const g2 = rows.filter((r) => String(r[groupColumn]) === String(group2)).map((r) => Number(r[valueColumn])).filter((v) => !Number.isNaN(v))
				return { group1: g1, group2: g2 }
			}
			case 'paired_t':
			case 'wilcoxon': {
				const { xColumn, yColumn } = variables
				const pairs = rows
					.map((r) => [Number(r[xColumn]), Number(r[yColumn])])
					.filter((p) => !Number.isNaN(p[0]) && !Number.isNaN(p[1]))
				return { x: pairs.map((p) => p[0]), y: pairs.map((p) => p[1]) }
			}
			case 'anova': {
				const { groupColumn, valueColumn } = variables
				const groups = {}
				rows.forEach((r) => {
					const g = String(r[groupColumn])
					const v = Number(r[valueColumn])
					if (!Number.isNaN(v)) (groups[g] = groups[g] || []).push(v)
				})
				return { groups: Object.values(groups), groupNames: Object.keys(groups) }
			}
			case 'chi_square':
			case 'fisher': {
				const { rowColumn, colColumn } = variables
				const rowVals = [...new Set(rows.map((r) => String(r[rowColumn])))]
				const colVals = [...new Set(rows.map((r) => String(r[colColumn])))]
				const matrix = rowVals.map((rv) =>
					colVals.map((cv) => rows.filter((r) => String(r[rowColumn]) === rv && String(r[colColumn]) === cv).length)
				)
				return { matrix, rowVals, colVals }
			}
			case 'pearson':
			case 'spearman': {
				const { xColumn, yColumn } = variables
				const pairs = rows
					.map((r) => [Number(r[xColumn]), Number(r[yColumn])])
					.filter((p) => !Number.isNaN(p[0]) && !Number.isNaN(p[1]))
				return { x: pairs.map((p) => p[0]), y: pairs.map((p) => p[1]) }
			}
			default:
				throw new mr.BizError('不支持的方法', 'UNSUPPORTED_METHOD')
		}
	},

	_buildAssumptions(method, extracted) {
		try {
			if (['independent_t', 'mannwhitney'].includes(method)) {
				return mr.stats.checkAssumptions({ type: 'two_group', x: extracted.group1, y: extracted.group2 })
			}
			if (['paired_t', 'wilcoxon'].includes(method)) {
				const d = extracted.x.map((v, i) => v - extracted.y[i])
				return mr.stats.checkAssumptions({ type: 'paired', d })
			}
			if (method === 'anova') {
				return mr.stats.checkAssumptions({ type: 'multi_group', groups: extracted.groups })
			}
			return { notes: ['相关/卡方方法的前提请结合数据分布与期望频数判断'] }
		} catch (e) {
			return { notes: ['前提检查失败：' + e.message] }
		}
	},

	async _executeTask(task) {
		const datasetId = task.biz_id
		const { method, variables } = task.payload
		try {
			await mr.heartbeat(db, task.task_id, 20, '正在读取数据集')
			const ds = await self._getDataset(datasetId, task.user_id)
			const data = await self._loadData(ds)
			const extracted = self._extractArrays(data.rows, method, variables)

			await mr.heartbeat(db, task.task_id, 55, '正在执行真实统计计算')
			let result
			switch (method) {
				case 'independent_t':
					result = mr.stats.tTestIndependent(extracted.group1, extracted.group2)
					break
				case 'paired_t':
					result = mr.stats.tTestPaired(extracted.x, extracted.y)
					break
				case 'anova':
					result = mr.stats.anova(extracted.groups)
					break
				case 'chi_square':
					result = mr.stats.chiSquare(extracted.matrix)
					break
				case 'fisher': {
					const m = extracted.matrix
					if (m.length !== 2 || m[0].length !== 2) {
						throw new Error('Fisher 精确检验当前仅支持 2×2 列联表，请改用卡方检验或合并类别')
					}
					result = mr.stats.fisherExact(m[0][0], m[0][1], m[1][0], m[1][1])
					break
				}
				case 'mannwhitney':
					result = mr.stats.mannWhitney(extracted.group1, extracted.group2)
					break
				case 'wilcoxon':
					result = mr.stats.wilcoxonPaired(extracted.x, extracted.y)
					break
				case 'pearson':
					result = mr.stats.pearson(extracted.x, extracted.y)
					break
				case 'spearman':
					result = mr.stats.spearman(extracted.x, extracted.y)
					break
			}
			if (!result) throw new Error('统计计算未返回结果')

			await mr.heartbeat(db, task.task_id, 85, '正在保存结果')
			const saved = await self._persistResult(task, result, 'node-mr-common')
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.COMPLETED,
				progress: 100,
				current_step: '分析完成',
				result_id: saved._id
			})
			return { resultId: saved._id, result }
		} catch (err) {
			console.error('[analysis-co] execute failed:', err)
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.FAILED,
				current_step: '分析失败',
				error_message: err.message
			})
			throw err
		}
	},

	async _persistResult(task, result, engine) {
		const now = mr.now()
		const doc = {
			user_id: task.user_id,
			task_id: task.task_id,
			dataset_id: task.biz_id,
			method: result.methodKey || task.payload.method,
			method_label: result.method || METHOD_LABELS[task.payload.method],
			variables: task.payload.variables || {},
			sample_size: result.n || null,
			statistic: result.statistic,
			statistic_name: result.statisticName || '',
			p_value: result.pValue,
			ci: result.ci95 || null,
			df: result.df || null,
			effect_size: result.cramersV || result.oddsRatio || result.r || result.rho || null,
			assumptions: result.assumptions || null,
			interpretation: result.interpretation || '',
			raw_result: result,
			ai_explanation: '',
			engine,
			created_at: now,
			updated_at: now
		}
		const addRes = await db.collection('analysis_results').add(doc)
		return { _id: addRes.id, ...doc }
	}
}

module.exports = self
