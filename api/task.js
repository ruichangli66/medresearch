import { callCo } from '@/utils/cloud'

/**
 * 统一任务中心 API（analysis_tasks 集合）。
 * 各业务云对象创建任务，task-co 负责统一查询、取消、重试、错误日志。
 */
export const taskApi = {
	listMyTasks: (params = {}) => callCo('task-co', 'listMyTasks', params, { silent: true }),
	get: (taskId) => callCo('task-co', 'get', { taskId }, { silent: true }),
	cancel: (taskId) => callCo('task-co', 'cancel', { taskId }),
	retry: (taskId) => callCo('task-co', 'retry', { taskId }),
	// 任务错误日志
	getLogs: (taskId) => callCo('task-co', 'getLogs', { taskId }, { silent: true })
}

export default taskApi
