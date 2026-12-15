/**
 * 本地缓存封装（uni.setStorageSync）。
 * 仅缓存 UI 偏好、最近选择等非敏感数据；医学原始数据与 Token 由 uniCloud 管理。
 */
const PREFIX = 'mr_'

export const storage = {
	set(key, value) {
		try {
			uni.setStorageSync(PREFIX + key, JSON.stringify(value))
			return true
		} catch (e) {
			console.warn('[storage.set]', key, e)
			return false
		}
	},
	get(key, fallback = null) {
		try {
			const raw = uni.getStorageSync(PREFIX + key)
			if (raw === '' || raw === null || raw === undefined) return fallback
			return typeof raw === 'string' ? JSON.parse(raw) : raw
		} catch (e) {
			return fallback
		}
	},
	remove(key) {
		try {
			uni.removeStorageSync(PREFIX + key)
		} catch (e) {
			/* ignore */
		}
	},
	clearAll() {
		try {
			const info = uni.getStorageInfoSync()
			;(info.keys || []).forEach((k) => {
				if (k.indexOf(PREFIX) === 0) uni.removeStorageSync(k)
			})
		} catch (e) {
			/* ignore */
		}
	}
}

export default storage
