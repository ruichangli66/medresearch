import { callCo } from '@/utils/cloud'

export const userApi = {
	login: (username, password) => callCo('user-co', 'login', { username, password }),
	register: (username, password, nickname) =>
		callCo('user-co', 'register', { username, password, nickname }),
	logout: () => callCo('user-co', 'logout', {}, { silent: true }),
	getProfile: () => callCo('user-co', 'getProfile', {}, { silent: true }),
	updateProfile: (patch) => callCo('user-co', 'updateProfile', patch),
	// 服务端配置状态（不返回任何密钥明文）
	getConfigStatus: () => callCo('user-co', 'getConfigStatus', {}, { silent: true })
}

export default userApi
