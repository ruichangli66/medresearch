'use strict'

/**
 * knowledge-co 文献知识库云对象
 * - 收藏分类/标签聚合（facets）
 * - 多篇文献横向对比（研究对象/样本量/指标/模型/统计方法/AUC/结论/局限）
 * - 全文检索（第一阶段：数据库正则 + chunks 关键词检索）
 * - RAG 检索增强问答（第一阶段：关键词检索 chunks + AI 生成；后续升级向量 embedding）
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const self = {
	/** 分类与标签聚合 */
	async getFacets() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db
				.collection('literature')
				.where({ user_id: auth.uid })
				.field({ category: true, tags: true, year: true, favorite: true })
				.limit(500)
				.get()
			const categoryMap = {}
			const tagMap = {}
			const yearMap = {}
			let favoriteCount = 0
			res.data.forEach((l) => {
				if (l.category) categoryMap[l.category] = (categoryMap[l.category] || 0) + 1
				;(l.tags || []).forEach((t) => {
					tagMap[t] = (tagMap[t] || 0) + 1
				})
				if (l.year) yearMap[l.year] = (yearMap[l.year] || 0) + 1
				if (l.favorite) favoriteCount++
			})
			return {
				categories: Object.entries(categoryMap).map(([name, count]) => ({ name, count })),
				tags: Object.entries(tagMap)
					.map(([name, count]) => ({ name, count }))
					.sort((a, b) => b.count - a.count),
				years: Object.entries(yearMap).map(([year, count]) => ({ year, count })).sort((a, b) => b.year - a.year),
				favoriteCount,
				total: res.data.length
			}
		})
	},

	async listCollections() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db
				.collection('literature')
				.where({ user_id: auth.uid, favorite: true })
				.orderBy('updated_at', 'desc')
				.limit(100)
				.get()
			return res.data
		})
	},

	/**
	 * 文献研究趋势分析（全部为数据库真实聚合，AI 仅在聚合结果上写综述，不编造数字）。
	 * 返回：年度文献量、全局高频关键词、年份×关键词矩阵、新兴关键词、分类趋势、标签、可选 AI 综述。
	 */
	async trendAnalysis(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const wantAi = params.ai !== false

			const res = await db
				.collection('literature')
				.where({ user_id: auth.uid })
				.field({ title: true, year: true, keywords: true, tags: true, category: true, favorite: true })
				.limit(1000)
				.get()
			const litList = res.data || []
			if (!litList.length) {
				return { empty: true, total: 0, message: '暂无文献，请先上传并完成解析' }
			}

			const normYear = (y) => {
				const n = parseInt(y, 10)
				return n >= 1900 && n <= 2100 ? n : null
			}

			const yearCountMap = new Map()
			const kwMap = new Map()
			const tagMap = new Map()
			const catMap = new Map()
			let validYearCount = 0

			litList.forEach((l) => {
				const y = normYear(l.year)
				if (y) {
					validYearCount++
					yearCountMap.set(y, (yearCountMap.get(y) || 0) + 1)
				}
				const kws = [...new Set((Array.isArray(l.keywords) ? l.keywords : []).map((k) => String(k).trim()).filter(Boolean))]
				kws.forEach((word) => {
					if (!kwMap.has(word)) kwMap.set(word, { word, count: 0, yearCount: new Map(), years: new Set() })
					const k = kwMap.get(word)
					k.count++
					if (y) {
						k.yearCount.set(y, (k.yearCount.get(y) || 0) + 1)
						k.years.add(y)
					}
				})
				;(Array.isArray(l.tags) ? l.tags : []).forEach((t) => tagMap.set(t, (tagMap.get(t) || 0) + 1))
				if (l.category) {
					if (!catMap.has(l.category)) catMap.set(l.category, new Map())
					if (y) catMap.get(l.category).set(y, (catMap.get(l.category).get(y) || 0) + 1)
				}
			})

			const years = [...yearCountMap.keys()].sort((a, b) => a - b)
			const yearlyCount = years.map((y) => ({ year: y, count: yearCountMap.get(y) }))

			const topKeywords = [...kwMap.values()]
				.map((k) => ({
					word: k.word,
					count: k.count,
					firstYear: k.years.size ? Math.min(...k.years) : null,
					lastYear: k.years.size ? Math.max(...k.years) : null,
					years: [...k.years].sort((a, b) => a - b)
				}))
				.sort((a, b) => b.count - a.count)
				.slice(0, 30)

			// 年份 × 关键词矩阵（取 Top 8 关键词供多折线图）
			const topForMatrix = topKeywords.slice(0, 8)
			const keywordYearMatrix = {
				years,
				keywords: topForMatrix.map((k) => ({
					word: k.word,
					counts: years.map((y) => (kwMap.get(k.word).yearCount.get(y) || 0))
				}))
			}

			// 新兴关键词：最近 1/3 年份频次高于早期
			const emergingKeywords = []
			if (years.length >= 2) {
				const splitIdx = Math.max(1, Math.floor((years.length * 2) / 3))
				const earlyYears = new Set(years.slice(0, splitIdx))
				const recentYears = new Set(years.slice(splitIdx))
				kwMap.forEach((k) => {
					let early = 0
					let recent = 0
					k.yearCount.forEach((c, y) => {
						if (recentYears.has(y)) recent += c
						else if (earlyYears.has(y)) early += c
					})
					if (recent >= 2 && recent > early) {
						emergingKeywords.push({
							word: k.word,
							recentCount: recent,
							earlyCount: early,
							growth: early ? Math.round((recent / early) * 100) / 100 : null,
							firstYear: k.years.size ? Math.min(...k.years) : null
						})
					}
				})
				emergingKeywords.sort((a, b) => b.recentCount - a.recentCount).splice(0, 12)
			}

			const categoryTrend = [...catMap.entries()]
				.map(([name, ym]) => ({
					name,
					total: [...ym.values()].reduce((a, b) => a + b, 0),
					counts: years.map((y) => ym.get(y) || 0)
				}))
				.sort((a, b) => b.total - a.total)
				.slice(0, 8)

			const topTags = [...tagMap.entries()]
				.map(([name, count]) => ({ name, count }))
				.sort((a, b) => b.count - a.count)
				.slice(0, 20)

			const result = {
				empty: false,
				total: litList.length,
				validYearCount,
				keywordCount: kwMap.size,
				yearRange: years.length ? { start: years[0], end: years[years.length - 1] } : null,
				yearlyCount,
				topKeywords,
				keywordYearMatrix,
				emergingKeywords,
				categoryTrend,
				topTags,
				aiSummary: null,
				model: '',
				aiError: ''
			}

			// 可选 AI 趋势综述（仅基于真实聚合；未配置 Key 时优雅降级）
			if (wantAi && topKeywords.length) {
				try {
					const ai = await mr.ai.chat({
						db,
						uid: auth.uid,
						messages: [
							{
								role: 'system',
								content:
									'你是医学科研文献计量分析专家。只依据给定的真实统计聚合数据（年度文献量、高频关键词、年份×关键词、新兴关键词、分类分布）撰写“研究发展趋势、规律与特点”综述。要求：1) 所有数字必须来自输入，不得编造文献、年份或数据；2) 分“整体趋势 / 热点主题 / 新兴方向 / 研究特点 / 对选题的启示”几个部分；3) 明确区分数据事实与你的推断；4) 中文，条理清晰，800 字以内。'
							},
							{
								role: 'user',
								content:
									'聚合数据：\n' +
									JSON.stringify(
										{
											total: result.total,
											yearRange: result.yearRange,
											yearlyCount,
											topKeywords: topKeywords.slice(0, 20),
											emergingKeywords,
											categoryTrend
										},
										null,
										2
									)
							}
						],
						temperature: 0.3,
						maxTokens: 2500,
						cacheKey: `trend_${auth.uid}_${mr.sha256(JSON.stringify({ y: years, k: topKeywords.slice(0, 20).map((x) => x.word) }))}`
					})
					result.aiSummary = ai.content
					result.model = ai.model
				} catch (e) {
					result.aiError = e.message || 'AI 综述暂不可用'
				}
			} else if (!topKeywords.length) {
				result.aiError = '文献库中暂无可统计的关键词，请先在文献详情中提取关键词。'
			}
			return result
		})
	},

	/** 多文献横向对比（结构化表格数据） */
	async compare(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ids = Array.isArray(params.literatureIds) ? params.literatureIds.slice(0, 6) : []
			if (ids.length < 2) throw new mr.BizError('请至少选择 2 篇文献进行对比', 'NEED_TWO')
			const rows = []
			for (const id of ids) {
				const litRes = await db.collection('literature').doc(id).get()
				const lit = litRes.data && litRes.data[0]
				mr.assertOwner(lit, auth.uid)
				let content = null
				if (lit.content_id) {
					const cRes = await db.collection('literature_content').doc(lit.content_id).get()
					content = cRes.data && cRes.data[0]
				}
				rows.push(self._buildCompareRow(lit, content))
			}
			return {
				columns: [
					{ key: 'title', label: '文献' },
					{ key: 'studyType', label: '研究类型/设计' },
					{ key: 'population', label: '研究对象' },
					{ key: 'sampleSize', label: '样本量' },
					{ key: 'dataSource', label: '数据来源' },
					{ key: 'indicators', label: '主要实验指标' },
					{ key: 'models', label: '预测/统计模型' },
					{ key: 'statMethods', label: '统计方法' },
					{ key: 'auc', label: 'AUC / 模型评价' },
					{ key: 'conclusion', label: '研究结论' },
					{ key: 'limitations', label: '局限性' }
				],
				rows
			}
		})
	},

	/** 对比 + AI 综合评述 */
	async compareWithAi(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ids = Array.isArray(params.literatureIds) ? params.literatureIds.slice(0, 6) : []
			if (ids.length < 2) throw new mr.BizError('请至少选择 2 篇文献', 'NEED_TWO')
			const compareData = await self.compare({ literatureIds: ids })
			const ai = await mr.ai.chat({
				db,
				uid: auth.uid,
				messages: [
					{
						role: 'system',
						content: '你是医学科研方法学专家。基于提供的多篇论文结构化对比表，撰写横向比较评述：研究对象与样本量差异、指标与模型异同、统计方法选择、AUC 等性能对比、结论一致性与局限。只基于材料，不编造数据；区分论文事实与 AI 评述。使用中文，分点清晰。'
					},
					{ role: 'user', content: '对比表数据：\n' + JSON.stringify(compareData.rows, null, 2) }
				],
				temperature: 0.3,
				maxTokens: 4000,
				cacheKey: `compare_${ids.slice().sort().join('_')}`
			})
			return { table: compareData, commentary: ai.content, model: ai.model }
		})
	},

	/** 全文检索（文献元数据 + 解析内容） */
	async search(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const keyword = String(params.keyword || '').trim()
			const { page, pageSize, skip, limit } = mr.paginate(params.page, params.pageSize)
			if (!keyword) return { list: [], total: 0 }
			const reg = new db.RegExp({ regexp: mr.escapeRegExp(keyword), options: 'i' })
			const orCond = dbCmd.or([
				{ title: reg },
				{ authors: reg },
				{ abstract: reg },
				{ keywords: reg },
				{ journal: reg }
			])
			const [listRes, countRes] = await Promise.all([
				db.collection('literature').where({ user_id: auth.uid }).where(orCond).orderBy('created_at', 'desc').skip(skip).limit(limit).get(),
				db.collection('literature').where({ user_id: auth.uid }).where(orCond).count()
			])
			return { list: listRes.data, total: countRes.total, page, pageSize }
		})
	},

	/**
	 * RAG 检索增强问答（第一阶段：关键词检索 chunks；后续可替换为向量检索）
	 */
	async ragQuery(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const question = String(params.question || '').trim()
			if (!question) throw new mr.BizError('请输入问题', 'EMPTY_QUESTION')
			const literatureIds = Array.isArray(params.literatureIds) ? params.literatureIds : []

			// 1. 检索相关文本块
			const chunks = await self._retrieveChunks(auth.uid, question, literatureIds, 6)
			if (!chunks.length) {
				return {
					answer: '在当前知识库中没有检索到与该问题足够相关的论文片段。请先上传并完成文献解析，或更换关键词。',
					citations: [],
					retrieved: 0
				}
			}

			// 2. 组装带编号的上下文
			const context = chunks
				.map((c, i) => `[${i + 1}]（文献：${c.literature_title}；章节：${c.section || '未知'}；页码：${c.page || '未知'}）\n${c.text}`)
				.join('\n\n')

			// 3. AI 基于检索片段回答
			const ai = await mr.ai.chat({
				db,
				uid: auth.uid,
				messages: [
					{
						role: 'system',
						content: '你是医学文献问答助手。只能依据下面提供的论文片段回答问题，不得使用片段之外的信息编造。回答中用 [编号] 标注引用来源；若片段不足以回答，明确说明。区分论文原文事实与你的解释。使用中文。'
					},
					{ role: 'user', content: `问题：${question}\n\n检索到的论文片段：\n${context}` }
				],
				temperature: 0.2,
				maxTokens: 3000,
				cacheKey: `rag_${mr.sha256(question + literatureIds.join(','))}`
			})

			const citations = chunks.map((c, i) => ({
				index: i + 1,
				literatureId: c.literature_id,
				title: c.literature_title,
				section: c.section,
				page: c.page,
				quote: (c.text || '').slice(0, 280)
			}))
			return { answer: ai.content, citations, retrieved: chunks.length, model: ai.model }
		})
	},

	/* ================= 内部 ================= */

	_buildCompareRow(lit, content) {
		const m = content?.methods || {}
		const d = content?.data || {}
		const stats = content?.stats || []
		const results = content?.results || {}
		const critique = content?.critique || {}
		const metrics = d.metrics || []
		const aucMetrics = metrics.filter((x) => x.auc).map((x) => `${x.indicator || ''}: AUC=${x.auc}`)
		const models = []
		stats.forEach((s) => {
			if (/logistic|cox|roc|机器学习|预测|回归|模型/i.test(s.method || '')) models.push(s.method)
		})
		;(m.statisticalMethods || []).forEach((x) => {
			if (/logistic|cox|roc|机器学习|预测|模型/i.test(x)) models.push(x)
		})
		const limitations = [
			...(critique.authorDisclosedLimitations || []),
			...(critique.aiPotentialLimitations || [])
		]
		return {
			literatureId: lit._id,
			title: lit.title || '未命名文献',
			studyType: m.studyType || '未报告',
			design: m.design || '',
			population: m.population || '未报告',
			sampleSize: m.sampleSize || d.totalSampleSize || '未报告',
			dataSource: m.dataSource || '未报告',
			indicators: [...(m.indicators || []), ...(d.primaryIndicators || [])].slice(0, 8).join('、') || '未报告',
			models: [...new Set(models)].join('、') || '未报告',
			statMethods: stats.map((s) => s.method).filter(Boolean).join('、') || (m.statisticalMethods || []).join('、') || '未报告',
			auc: aucMetrics.join('；') || '未报告',
			conclusion: results.conclusion || '未报告',
			limitations: limitations.slice(0, 4).join('；') || '未报告'
		}
	},

	async _retrieveChunks(uid, question, literatureIds, topK) {
		// 提取查询词：英文单词 + 中文 2-gram
		const terms = new Set()
		const enWords = question.toLowerCase().match(/[a-z0-9]{2,}/g) || []
		enWords.forEach((w) => terms.add(w))
		const chinese = question.replace(/[^\u4e00-\u9fa5]+/g, ' ')
		chinese.split(/\s+/).forEach((seg) => {
			for (let i = 0; i < seg.length - 1; i++) terms.add(seg.slice(i, i + 2))
			if (seg.length <= 4) terms.add(seg)
		})
		const termArr = [...terms].filter((t) => t.length >= 2).slice(0, 30)

		const where = { user_id: uid }
		if (literatureIds && literatureIds.length) where.literature_id = dbCmd.in(literatureIds)
		const res = await db
			.collection('literature_chunks')
			.where(where)
			.limit(2000)
			.get()
		const chunks = res.data || []
		const scored = chunks
			.map((c) => {
				const text = String(c.text || '').toLowerCase()
				let score = 0
				termArr.forEach((t) => {
					if (text.includes(t.toLowerCase())) score += 1
				})
				return { ...c, score }
			})
			.filter((c) => c.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, topK)

		// 补充文献标题
		const litIds = [...new Set(scored.map((c) => c.literature_id))]
		const litMap = {}
		for (const id of litIds) {
			try {
				const r = await db.collection('literature').doc(id).get()
				if (r.data && r.data[0]) litMap[id] = r.data[0].title
			} catch (e) {}
		}
		return scored.map((c) => ({ ...c, literature_title: litMap[c.literature_id] || '未知文献' }))
	}
}

module.exports = self
