import { callCo } from '@/utils/cloud'

/**
 * 文献知识库 API：收藏、分类、标签、全文检索、多文献横向对比。
 */
export const knowledgeApi = {
	listCollections: () => callCo('knowledge-co', 'listCollections', {}, { silent: true }),
	// 多文献对比：研究对象/样本量/指标/模型/统计方法/AUC/结论/局限
	compare: (literatureIds) =>
		callCo('knowledge-co', 'compare', { literatureIds }, { loading: true, loadingText: '生成对比表…' }),
	// 对比 + AI 综合评述（可选）
	compareWithAi: (literatureIds) =>
		callCo('knowledge-co', 'compareWithAi', { literatureIds }, { loading: true, loadingText: 'AI 综合对比中…' }),
	search: (keyword, params = {}) =>
		callCo('knowledge-co', 'search', { keyword, ...params }, { silent: true }),
	// 标签云 / 分类统计
	getFacets: () => callCo('knowledge-co', 'getFacets', {}, { silent: true }),
	// 文献研究趋势分析（年度文献量 / 年份×关键词矩阵 / 高频与新兴关键词 / 分类趋势 + 可选 AI 综述）
	trendAnalysis: (params = {}) =>
		callCo('knowledge-co', 'trendAnalysis', params, { silent: true }),
	// 预留 RAG：基于文献 chunks 的检索增强问答
	ragQuery: (question, literatureIds) =>
		callCo('knowledge-co', 'ragQuery', { question, literatureIds }, { silent: true })
}

export default knowledgeApi
