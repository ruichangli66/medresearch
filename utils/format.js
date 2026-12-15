/**
 * 格式化工具：日期、数字、文件大小、统计量展示。
 * 所有统计数值保留原始计算精度，展示层只做格式化，不做篡改。
 */

export function formatDate(input, withTime = true) {
	if (!input && input !== 0) return '—'
	const d = input instanceof Date ? input : new Date(input)
	if (isNaN(d.getTime())) return '—'
	const pad = (n) => String(n).padStart(2, '0')
	const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
	if (!withTime) return date
	return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 时间戳 / 日期 -> YYYY-MM-DD HH:mm（与 formatDate(input, true) 等价，供页面以 formatTime 名称引用） */
export function formatTime(input) {
	return formatDate(input, true)
}

export function formatRelative(input) {
	if (!input && input !== 0) return '—'
	const d = new Date(input)
	if (isNaN(d.getTime())) return '—'
	const diff = Date.now() - d.getTime()
	const min = Math.floor(diff / 60000)
	if (min < 1) return '刚刚'
	if (min < 60) return `${min} 分钟前`
	const hour = Math.floor(min / 60)
	if (hour < 24) return `${hour} 小时前`
	const day = Math.floor(hour / 24)
	if (day < 30) return `${day} 天前`
	return formatDate(input, false)
}

export function formatNumber(value, digits = 3) {
	if (value === null || value === undefined || value === '') return '—'
	const n = Number(value)
	if (Number.isNaN(n)) return String(value)
	if (Math.abs(n) >= 1e9) return n.toExponential(2)
	return n.toFixed(digits).replace(/\.?0+$/, '')
}

/** P 值展示：小于 0.001 显示 <0.001，避免伪造精度 */
export function formatP(p) {
	if (p === null || p === undefined || p === '') return '—'
	const n = Number(p)
	if (Number.isNaN(n)) return String(p)
	if (n < 0.001) return '<0.001'
	return n.toFixed(3)
}

export function formatFileSize(bytes) {
	if (!bytes && bytes !== 0) return '—'
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
	return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatPercent(value, digits = 1) {
	if (value === null || value === undefined || value === '') return '—'
	const n = Number(value)
	if (Number.isNaN(n)) return String(value)
	return `${(n * 100).toFixed(digits)}%`
}

/** 安全解析 JSON 字符串 */
export function safeParse(str, fallback = null) {
	if (typeof str !== 'string') return str ?? fallback
	try {
		return JSON.parse(str)
	} catch (e) {
		return fallback
	}
}

/** 生成简短唯一 ID（前端临时 ID，正式 ID 由云端生成） */
export function tempId(prefix = 'tmp') {
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export default {
	formatDate,
	formatTime,
	formatRelative,
	formatNumber,
	formatP,
	formatFileSize,
	formatPercent,
	safeParse,
	tempId
}
