import { defineStore } from 'pinia'
import { storage } from '@/utils/storage'

/**
 * 应用全局 UI 与"当前工作上下文"：
 * - 移动端抽屉开关
 * - 当前选中的文献 / 数据集（AI 助手与联合分析优先使用）
 * - Python 统计服务状态
 */
export const useAppStore = defineStore('app', {
	state: () => ({
		drawerOpen: false,
		currentLiteratureId: storage.get('currentLiteratureId', ''),
		currentDatasetId: storage.get('currentDatasetId', ''),
		pyServiceOnline: null, // null=未知 true/false
		pyServiceUrl: storage.get('pyServiceUrl', ''),
		aiConfigured: null
	}),
	actions: {
		toggleDrawer(force) {
			this.drawerOpen = typeof force === 'boolean' ? force : !this.drawerOpen
		},
		setCurrentLiterature(id) {
			this.currentLiteratureId = id || ''
			storage.set('currentLiteratureId', this.currentLiteratureId)
		},
		setCurrentDataset(id) {
			this.currentDatasetId = id || ''
			storage.set('currentDatasetId', this.currentDatasetId)
		},
		setPyServiceStatus(online, url) {
			this.pyServiceOnline = online
			if (url) {
				this.pyServiceUrl = url
				storage.set('pyServiceUrl', url)
			}
		},
		setAiConfigured(v) {
			this.aiConfigured = v
		}
	}
})
