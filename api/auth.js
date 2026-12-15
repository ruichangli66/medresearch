/**
 * 本地邮箱 / 用户名账号 API（由 Python FastAPI 服务 /api/auth 提供）。
 *
 * 开发期 H5 走 manifest 代理 /pyapi -> 127.0.0.1:8765，无跨域；
 * App / 小程序端走设置中的 Python 服务完整地址（见 api/python.js 的 getPyBase）。
 *
 * 账号数据保存在本机 python-service/data/mr_auth.db，不经过 uniCloud。
 * 云端 uniCloud 账号仍保留在 user-co，关联并部署后可切换（见 store/user.js 的 loginCloud）。
 */
import { request } from './python'
import { storage } from '@/utils/storage'

function authHeaders() {
	const token = storage.get('token', '')
	return token ? { Authorization: `Bearer ${token}` } : {}
}

export const authApi = {
	// 注册并直接登录，返回 { token, userInfo }
	register: (username, password, nickname) =>
		request('/api/auth/register', {
			method: 'POST',
			body: JSON.stringify({ username, password, nickname: nickname || '' })
		}),
	// 登录，返回 { token, userInfo }
	login: (username, password) =>
		request('/api/auth/login', {
			method: 'POST',
			body: JSON.stringify({ username, password })
		}),
	// 当前登录用户（校验 token）
	me: () => request('/api/auth/me', { headers: authHeaders() }),
	// 退出（使服务端 token 失效）
	logout: () => request('/api/auth/logout', { method: 'POST', headers: authHeaders() }),
	// 账号服务状态（注册用户数等）
	status: () => request('/api/auth/status', { timeout: 5000 })
}

export default authApi
