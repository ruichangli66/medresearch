import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import uviewPlus from 'uview-plus'
import App from './App.vue'
import { initTheme } from './utils/theme'

export function createApp() {
	const app = createSSRApp(App)
	app.use(createPinia())
	app.use(uviewPlus)

	// 全局主题初始化（薄荷绿科研 SaaS 设计令牌）
	initTheme()

	// 全局错误兜底：避免白屏，错误进入控制台与可观测日志
	app.config.errorHandler = (err, instance, info) => {
		console.error('[MedResearch AI][global error]', info, err)
	}

	return {
		app
	}
}
