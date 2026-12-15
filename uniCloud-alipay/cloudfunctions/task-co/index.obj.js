'use strict'

/**
 * task-co 统一任务中心
 * 列表 / 详情 / 取消 / 重试 / 错误日志。
 * 任务记录由各业务云对象写入 analysis_tasks，本对象只做统一查询与状态操作。
 */
const mr = require('mr-common')
const db = uniCloud.database()

const self = {
	async listMyTasks(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const statuses = Array.isArray(params.statuses)
				? params.statuses
				: params.status
				? [params.status]
				: undefined
			return mr.listTasks(db, auth.uid, {
				statuses,
				taskType: params.taskType,
				page: params.page,
				pageSize: params.pageSize
			})
		})
	},

	async get(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			return mr.getTask(db, params.taskId, auth.uid)
		})
	},

	async cancel(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			if ([mr.STATUS.COMPLETED, mr.STATUS.CANCELLED].includes(task.status)) {
				throw new mr.BizError('当前任务状态不可取消', 'INVALID_STATE')
			}
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.CANCELLED,
				current_step: '用户已取消',
				progress: task.progress
			})
			// 记录操作日志
			await self._log(auth.uid, 'task_cancel', task.task_id, { taskType: task.task_type })
			return { success: true, taskId: task.task_id }
		})
	},

	/** 重试：重置为 pending，由定时触发器或前端 resume 拾取执行 */
	async retry(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			if (task.status === mr.STATUS.PROCESSING) {
				throw new mr.BizError('任务正在执行中，无需重试', 'INVALID_STATE')
			}
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.PENDING,
				progress: 0,
				current_step: '等待重新执行',
				error_message: '',
				retry_count: (task.retry_count || 0) + 1,
				heartbeat_at: mr.now()
			})
			await self._log(auth.uid, 'task_retry', task.task_id, {
				taskType: task.task_type,
				retryCount: (task.retry_count || 0) + 1
			})
			return { success: true, taskId: task.task_id }
		})
	},

	async getLogs(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const task = await mr.getTask(db, params.taskId, auth.uid)
			const res = await db
				.collection('operation_logs')
				.where({ user_id: auth.uid, target_id: task.task_id })
				.orderBy('created_at', 'desc')
				.limit(50)
				.get()
			return { task, logs: res.data }
		})
	},

	async _log(uid, action, targetId, detail) {
		try {
			await db.collection('operation_logs').add({
				user_id: uid,
				action,
				target_type: 'analysis_task',
				target_id: targetId,
				detail: detail || {},
				created_at: mr.now()
			})
		} catch (e) {
			/* 日志失败不影响主流程 */
		}
	}
}

module.exports = self
