import { defineStore } from 'pinia'
import { callCo } from '@/utils/cloud'
import { TASK_STATUS } from '@/utils/constants'

/**
 * 异步任务状态：
 * - 云端任务独立运行，关闭页面不影响；
 * - 前端仅在任务中心/详情页轮询，轮询可暂停；
 * - 重复任务由云端按业务幂等键检测。
 */
export const useTaskStore = defineStore('task', {
	state: () => ({
		activeTasks: [],
		pollTimer: null,
		polling: false,
		lastFetchAt: 0
	}),
	getters: {
		runningCount: (s) => s.activeTasks.filter((t) => [TASK_STATUS.PENDING, TASK_STATUS.PROCESSING].includes(t.status)).length
	},
	actions: {
		async fetchActiveTasks() {
			try {
				const list = await callCo('task-co', 'listMyTasks', {
					statuses: [TASK_STATUS.PENDING, TASK_STATUS.PROCESSING],
					pageSize: 20
				}, { silent: true })
				this.activeTasks = Array.isArray(list) ? list : list?.data || []
				this.lastFetchAt = Date.now()
				return this.activeTasks
			} catch (e) {
				// 云空间未关联时静默，首页显示引导而非报错
				this.activeTasks = []
				return []
			}
		},
		startPolling(intervalMs = 4000) {
			if (this.polling) return
			this.polling = true
			this.fetchActiveTasks()
			this.pollTimer = setInterval(() => {
				this.fetchActiveTasks()
			}, intervalMs)
		},
		pausePolling() {
			this.polling = false
			if (this.pollTimer) {
				clearInterval(this.pollTimer)
				this.pollTimer = null
			}
		},
		restorePolling() {
			// 仅在存在未完成任务时恢复轮询
			this.fetchActiveTasks().then(() => {
				if (this.runningCount > 0) this.startPolling()
			})
		},
		refreshActiveTasks() {
			this.fetchActiveTasks()
		},
		async cancelTask(taskId) {
			return callCo('task-co', 'cancel', { taskId }, { loading: true, loadingText: '取消中…' })
		},
		async retryTask(taskId) {
			return callCo('task-co', 'retry', { taskId }, { loading: true, loadingText: '重新提交…' })
		},
		async getTask(taskId) {
			return callCo('task-co', 'get', { taskId }, { silent: true })
		}
	}
})
