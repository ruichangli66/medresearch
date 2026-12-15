'use strict'

/**
 * literature-co 文献库云对象
 * 首页真实统计、文献列表/详情/检索/收藏/标签/分类/删除。
 * 文献解析与结构化提取由 parser-co 负责。
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const self = {
	/** 首页工作台统计：全部来自数据库真实聚合，不使用模拟数据 */
	async getStats() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const [
				litTotal,
				litParsed,
				datasetTotal,
				resultTotal,
				taskTotal,
				taskRunning
			] = await Promise.all([
				db.collection('literature').where({ user_id: uid }).count(),
				db
					.collection('literature')
					.where({ user_id: uid, parse_status: 'completed' })
					.count(),
				db.collection('datasets').where({ user_id: uid }).count(),
				db.collection('analysis_results').where({ user_id: uid }).count(),
				db
					.collection('analysis_tasks')
					.where({
						user_id: uid,
						task_type: dbCmd.in(['statistics', 'joint_analysis', 'report_generate'])
					})
					.count(),
				db
					.collection('analysis_tasks')
					.where({
						user_id: uid,
						status: dbCmd.in(['pending', 'processing'])
					})
					.count()
			])
			return {
				literatureTotal: litTotal.total,
				literatureParsed: litParsed.total,
				datasetTotal: datasetTotal.total,
				analysisTotal: taskTotal.total,
				analysisCompleted: resultTotal.total,
				analysisRunning: taskRunning.total
			}
		})
	},

	async getRecent(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const limit = Math.min(10, parseInt(params.limit, 10) || 5)
			const res = await db
				.collection('literature')
				.where({ user_id: auth.uid })
				.orderBy('created_at', 'desc')
				.limit(limit)
				.get()
			return res.data
		})
	},

	async list(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { page, pageSize, skip, limit } = mr.paginate(params.page, params.pageSize)
			const where = { user_id: auth.uid }
			if (params.status) where.parse_status = params.status
			if (params.category) where.category = params.category
			if (params.favorite === true || params.favorite === 'true') where.favorite = true
			if (params.tag) where.tags = dbCmd.in([params.tag])

			// 关键词在标题/作者/摘要/关键词/期刊中模糊匹配
			let query = db.collection('literature').where(where)
			let countQuery = db.collection('literature').where(where)
			if (params.keyword && String(params.keyword).trim()) {
				const reg = new db.RegExp({
					regexp: mr.escapeRegExp(String(params.keyword).trim()),
					options: 'i'
				})
				const orCond = dbCmd.or([
					{ title: reg },
					{ authors: reg },
					{ abstract: reg },
					{ keywords: reg },
					{ journal: reg }
				])
				query = query.where(orCond)
				countQuery = countQuery.where(orCond)
			}
			const [listRes, countRes] = await Promise.all([
				query.orderBy('created_at', 'desc').skip(skip).limit(limit).get(),
				countQuery.count()
			])
			return { list: listRes.data, total: countRes.total, page, pageSize }
		})
	},

	async getDetail(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const id = params.id
			if (!id) throw new mr.BizError('缺少文献 ID', 'MISSING_ID')
			const litRes = await db.collection('literature').doc(id).get()
			const lit = litRes.data && litRes.data[0]
			mr.assertOwner(lit, auth.uid)
			let content = null
			if (lit.content_id) {
				const cRes = await db.collection('literature_content').doc(lit.content_id).get()
				content = cRes.data && cRes.data[0]
			}
			return { literature: lit, content }
		})
	},

	async search(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const keyword = String(params.keyword || '').trim()
			const { page, pageSize, skip, limit } = mr.paginate(params.page, params.pageSize)
			if (!keyword) return { list: [], total: 0, page, pageSize }
			const reg = new db.RegExp({ regexp: mr.escapeRegExp(keyword), options: 'i' })
			const orCond = dbCmd.or([
				{ title: reg },
				{ authors: reg },
				{ abstract: reg },
				{ keywords: reg },
				{ journal: reg },
				{ 'content.methods': reg },
				{ 'content.stats': reg }
			])
			const baseWhere = { user_id: auth.uid }
			const [listRes, countRes] = await Promise.all([
				db.collection('literature').where(baseWhere).where(orCond).orderBy('created_at', 'desc').skip(skip).limit(limit).get(),
				db.collection('literature').where(baseWhere).where(orCond).count()
			])
			return { list: listRes.data, total: countRes.total, page, pageSize }
		})
	},

	async toggleFavorite(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const lit = await self._getOwned(params.id, auth.uid)
			await db.collection('literature').doc(lit._id).update({
				favorite: !!params.favorite,
				updated_at: mr.now()
			})
			return { id: lit._id, favorite: !!params.favorite }
		})
	},

	async updateTags(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const lit = await self._getOwned(params.id, auth.uid)
			const tags = Array.isArray(params.tags)
				? [...new Set(params.tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 20)
				: []
			await db.collection('literature').doc(lit._id).update({ tags, updated_at: mr.now() })
			return { id: lit._id, tags }
		})
	},

	async updateCategory(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const lit = await self._getOwned(params.id, auth.uid)
			await db.collection('literature').doc(lit._id).update({
				category: String(params.category || '').slice(0, 30),
				updated_at: mr.now()
			})
			return { id: lit._id, category: params.category }
		})
	},

	/**
	 * 重新提取关键词（规则引擎，离线可用；自动合并文献已有的 AI 关键词）。
	 * 文本来源：标题 + 摘要 + 结构化板块 + 原文文本块（最多约 2 万字）。
	 */
	async extractKeywords(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const lit = await self._getOwned(params.id, auth.uid)

			const collectStrings = (obj, depth = 0) => {
				const out = []
				if (!obj || depth > 4) return out
				if (typeof obj === 'string') return [obj]
				if (Array.isArray(obj)) {
					obj.forEach((x) => out.push(...collectStrings(x, depth + 1)))
				} else if (typeof obj === 'object') {
					Object.keys(obj).forEach((k) => out.push(...collectStrings(obj[k], depth + 1)))
				}
				return out
			}

			const textParts = []
			if (lit.abstract) textParts.push(lit.abstract)
			if (lit.content_id) {
				try {
					const cRes = await db.collection('literature_content').doc(lit.content_id).get()
					const c = cRes.data && cRes.data[0]
					if (c) {
						;['background', 'methods', 'data', 'results', 'critique'].forEach((k) => {
							textParts.push(collectStrings(c[k]).join(' '))
						})
					}
				} catch (e) {}
			}
			try {
				const chRes = await db
					.collection('literature_chunks')
					.where({ literature_id: lit._id })
					.limit(40)
					.get()
				let used = 0
				;(chRes.data || []).forEach((ch) => {
					const t = String(ch.text || '')
					if (used + t.length > 20000) return
					textParts.push(t)
					used += t.length
				})
			} catch (e) {}

			const result = mr.keywords.extractKeywords({
				title: lit.title || '',
				abstract: lit.abstract || '',
				text: textParts.join('\n'),
				aiKeywords: Array.isArray(lit.keywords) ? lit.keywords : [],
				topN: 15
			})

			await db.collection('literature').doc(lit._id).update({
				keywords: result.words,
				updated_at: mr.now()
			})
			return { id: lit._id, keywords: result.words, detail: result.keywords, count: result.words.length }
		})
	},

	async remove(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const lit = await self._getOwned(params.id, auth.uid)
			// 删除云端原始 PDF（失败不阻断数据库清理）
			if (lit.file_id) {
				try {
					await uniCloud.deleteFile({ fileList: [lit.file_id] })
				} catch (e) {
					console.warn('[literature-co] deleteFile failed', e.message)
				}
			}
			await db.collection('literature').doc(lit._id).remove()
			if (lit.content_id) {
				try {
					await db.collection('literature_content').doc(lit.content_id).remove()
				} catch (e) {}
			}
			try {
				await db.collection('literature_chunks').where({ literature_id: lit._id }).remove()
			} catch (e) {}
			return { success: true, id: lit._id }
		})
	},

	async _getOwned(id, uid) {
		if (!id) throw new mr.BizError('缺少文献 ID', 'MISSING_ID')
		const res = await db.collection('literature').doc(id).get()
		const lit = res.data && res.data[0]
		mr.assertOwner(lit, uid)
		return lit
	}
}

module.exports = self
