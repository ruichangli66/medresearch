'use strict'

/**
 * report-co 科研报告云对象
 * 报告由 ai-co.generateReport 异步生成并写入 reports 集合；
 * 本对象负责列表、详情、删除、临时下载地址与报告模板。
 */
const mr = require('mr-common')
const db = uniCloud.database()

const TEMPLATES = [
	{
		id: 'literature_review',
		name: '文献精读报告',
		description: '基于单篇论文的结构化精读：背景、方法、数据、统计、结果、局限与启发',
		sections: ['摘要', '研究背景与目的', '研究方法', '研究数据与指标', '统计方法与结果', '结果解读', '研究局限', '对本课题的启发']
	},
	{
		id: 'data_analysis',
		name: '数据分析报告',
		description: '基于实验数据集与真实统计结果：数据概况、质量、描述统计、推断统计、图表与结论',
		sections: ['数据概况', '数据质量评估', '描述性统计', '推断统计结果', '可视化图表', '结果解读', '局限与建议']
	},
	{
		id: 'joint_analysis',
		name: '文献-数据联合分析报告',
		description: '论文方法与自有数据的匹配分析、方法适用性、推荐分析路径与待确认问题',
		sections: ['研究背景', '论文设计回顾', '自有数据概况', '指标与变量匹配', '方法适用性评估', '推荐分析步骤', '待确认问题', '结论']
	},
	{
		id: 'research_proposal',
		name: '课题设计参考报告',
		description: '综合多篇文献，形成研究问题、设计、样本量、统计计划与创新点参考',
		sections: ['研究问题与假设', '文献依据', '研究设计建议', '样本量与分组', '统计分析计划', '质量控制', '创新点与风险']
	}
]

const self = {
	async list(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { page, pageSize, skip, limit } = mr.paginate(params.page, params.pageSize)
			const where = { user_id: auth.uid }
			if (params.type) where.type = params.type
			const [listRes, countRes] = await Promise.all([
				db.collection('reports').where(where).orderBy('created_at', 'desc').skip(skip).limit(limit).get(),
				db.collection('reports').where(where).count()
			])
			return {
				list: listRes.data.map((r) => ({
					_id: r._id,
					title: r.title,
					type: r.type,
					status: r.status,
					model: r.model,
					hasFile: !!r.file_id,
					created_at: r.created_at,
					updated_at: r.updated_at
				})),
				total: countRes.total,
				page,
				pageSize
			}
		})
	},

	async get(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('reports').doc(params.reportId).get()
			const report = res.data && res.data[0]
			mr.assertOwner(report, auth.uid)
			return report
		})
	},

	async remove(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('reports').doc(params.reportId).get()
			const report = res.data && res.data[0]
			mr.assertOwner(report, auth.uid)
			if (report.file_id) {
				try {
					await uniCloud.deleteFile({ fileList: [report.file_id] })
				} catch (e) {}
			}
			await db.collection('reports').doc(params.reportId).remove()
			return { success: true }
		})
	},

	/** 获取报告文件临时下载地址（云存储 fileID 不直接暴露） */
	async getDownloadUrl(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db.collection('reports').doc(params.reportId).get()
			const report = res.data && res.data[0]
			mr.assertOwner(report, auth.uid)
			if (!report.file_id) throw new mr.BizError('报告文件尚未生成', 'FILE_NOT_READY')
			const urlRes = await uniCloud.getTempFileURL({ fileList: [report.file_id] })
			const item = urlRes.fileList && urlRes.fileList[0]
			if (!item || !item.tempFileURL) throw new mr.BizError('获取下载地址失败', 'URL_FAILED')
			return { url: item.tempFileURL, fileName: `${report.title || '科研报告'}.md` }
		})
	},

	async listTemplates() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			await mr.optionalAuth(clientInfo, db)
			return TEMPLATES
		})
	}
}

module.exports = self
