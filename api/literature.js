import { callCo } from '@/utils/cloud'

/**
 * 文献库 API。文献解析由 parser-co 负责，本模块负责文献记录的查询与管理。
 */
export const literatureApi = {
	// 首页工作台统计（真实数据库聚合）
	getStats: () => callCo('literature-co', 'getStats', {}, { silent: true }),
	getRecent: (limit = 5) => callCo('literature-co', 'getRecent', { limit }, { silent: true }),
	list: (params = {}) => callCo('literature-co', 'list', params, { silent: true }),
	getDetail: (id) => callCo('literature-co', 'getDetail', { id }, { silent: true }),
	remove: (id) => callCo('literature-co', 'remove', { id }, { loading: true, loadingText: '删除中…' }),
	toggleFavorite: (id, favorite) => callCo('literature-co', 'toggleFavorite', { id, favorite }, { silent: true }),
	updateTags: (id, tags) => callCo('literature-co', 'updateTags', { id, tags }, { silent: true }),
	updateCategory: (id, category) => callCo('literature-co', 'updateCategory', { id, category }, { silent: true }),
	// 重新提取关键词（规则引擎离线可用，自动合并已有 AI 关键词）
	extractKeywords: (id) =>
		callCo('literature-co', 'extractKeywords', { id }, { silent: true }),
	// 全文检索（第一阶段服务端模糊匹配；后续升级 RAG 向量检索）
	search: (keyword, params = {}) =>
		callCo('literature-co', 'search', { keyword, ...params }, { silent: true })
}

export default literatureApi
