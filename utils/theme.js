/**
 * 主题初始化：把设计令牌写入 CSS 变量，供 H5/小程序/APP 统一使用。
 * 主题色固定为柔和薄荷绿，不提供花哨切换，保证科研工具的专业感。
 */
export const THEME = {
	primary: '#2fb8a6',
	primaryDark: '#1d9c8c',
	primaryLight: '#e3f5f1',
	blue: '#6fa8c9',
	bg: '#f5faf8',
	card: '#ffffff',
	text: '#1e2d2a',
	text2: '#556763',
	text3: '#8fa09c',
	border: '#e4eeeb'
}

export function initTheme() {
	// #ifdef H5
	try {
		const root = document.documentElement
		Object.keys(THEME).forEach((key) => {
			root.style.setProperty('--mr-' + key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), THEME[key])
		})
	} catch (e) {
		// 非 H5 环境忽略，变量已在 common.scss 中提供默认值
	}
	// #endif
}

export default THEME
