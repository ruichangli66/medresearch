import { callCo } from '@/utils/cloud'

/**
 * 统计分析 API。
 * 真实计算由 Python 统计服务完成（主引擎），云函数负责任务编排、结果入库、
 * 权限校验与 AI 解读；云函数内置 Node 统计引擎仅作为 Python 服务不可用时的兜底，
 * 两者都是真实数学计算，AI 不生成统计数字。
 */
export const analysisApi = {
	// 创建分析任务（method 见 utils/constants.js STAT_METHODS）
	createTask: (payload) =>
		callCo('analysis-co', 'createTask', payload, { loading: true, loadingText: '提交分析…' }),
	// 云端内置统计引擎直接执行（Python 服务不可用时的兜底，真实计算）
	runTask: (taskId) =>
		callCo('analysis-co', 'runTask', { taskId }, { loading: true, loadingText: '云端计算中…' }),
	// Python 主引擎计算完成后，把真实结果提交入库（供 AI 解读与报告引用）
	saveResult: (payload) =>
		callCo('analysis-co', 'saveResult', payload, { silent: true }),
	getTask: (taskId) => callCo('analysis-co', 'getTask', { taskId }, { silent: true }),
	listTasks: (params = {}) => callCo('analysis-co', 'listTasks', params, { silent: true }),
	// 注意：后端按 analysis_results 主键 resultId 查询（非 taskId）
	getResult: (resultId) => callCo('analysis-co', 'getResult', { resultId }, { silent: true }),
	listResults: (datasetId) =>
		callCo('analysis-co', 'listResults', { datasetId }, { silent: true }),
	// 分析前提检查（分布/方差齐性/样本量/独立性）
	checkAssumptions: (payload) =>
		callCo('analysis-co', 'checkAssumptions', payload, { silent: true }),
	// 联合分析：论文方法 vs 用户数据
	jointAnalyze: (payload) =>
		callCo('analysis-co', 'jointAnalyze', payload, { loading: true, loadingText: '联合分析中…' }),
	// AI 解读某条统计结果（服务端调用 DeepSeek）
	explain: (resultId, options = {}) =>
		callCo('analysis-co', 'explain', { resultId, ...options }, { loading: true, loadingText: 'AI 解读中…' }),
	// AI 解读数据规律与特点（输入为 Python 真实扫描得到的 profile/patterns，AI 只解读不编造）
	explainPatterns: (payload) =>
		callCo('analysis-co', 'explainPatterns', payload, { silent: true })
}

export default analysisApi
