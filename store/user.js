import { defineStore } from 'pinia'
import { storage } from '@/utils/storage'
import { callCo } from '@/utils/cloud'
import authApi from '@/api/auth'
import { isPublicH5 } from '@/utils/runtime-env'

/**
 * 用户状态。
 * 身份以服务端校验为准：前端只保存 token 与展示资料，
 * 任何业务请求都由云函数 / 本地账号服务从请求头 token 解析 user_id，不信任前端传入的 user_id。
 *
 * 登录方式（userInfo.authProvider）：
 * - local：本地 Python 账号服务（/api/auth，SQLite），未关联 uniCloud 时即可用；
 * - cloud：uniCloud 云端 user-co（关联空间并部署云函数后可用，见 loginCloud）；
 * - demo ：免登录本地演示（不注册、不联网）。
 */
/**
 * 把当前会话 token 注入 uniCloud 云对象请求的 clientInfo.customHeader['x-mr-token']。
 * 注意：uniCloud H5/App/小程序 SDK 没有 setCustomHeader 方法（旧代码调用会静默失败，
 * 导致云函数收不到 token 而全部返回 NOT_LOGIN），正确入口是 setCustomClientInfo。
 * 同时兼容不支持该 API 的平台（失败时静默，云函数仍可从其它渠道取 token）。
 */
function applyCloudToken(token) {
	try {
		if (typeof uniCloud !== 'undefined' && uniCloud && typeof uniCloud.setCustomClientInfo === 'function') {
			uniCloud.setCustomClientInfo({ customHeader: { 'x-mr-token': token || '' } })
		}
	} catch (e) {
		/* 部分平台不支持时忽略 */
	}
}

export const useUserStore = defineStore('user', {
	state: () => ({
		token: '',
		userInfo: null,
		// 云端 user-co 签发的 token（与本地 Python token 是两套），需持久化，
		// 否则刷新页面后 restore() 会用本地 token 覆盖云函数请求头，导致云函数 NOT_LOGIN。
		cloudToken: '',
		cloudUserInfo: null,
		restored: false
	}),
	getters: {
		isLogin: (s) => !!s.token && !!s.userInfo,
		displayName: (s) => s.userInfo?.nickname || s.userInfo?.username || '科研用户',
		userId: (s) => s.userInfo?._id || '',
		authProvider: (s) => s.userInfo?.authProvider || (s.userInfo?.demo ? 'demo' : ''),
		authModeText: (s) => {
			const p = s.userInfo?.authProvider || (s.userInfo?.demo ? 'demo' : '')
			if (p === 'local') return '本地邮箱账号'
			if (p === 'cloud') return '云端账号'
			if (p === 'demo') return '演示模式（本地）'
			return ''
		}
	},
	actions: {
		restore() {
			this.token = storage.get('token', '')
			this.userInfo = storage.get('userInfo', null)
			this.cloudToken = storage.get('cloudToken', '')
			this.cloudUserInfo = storage.get('cloudUserInfo', null)
			this.restored = true
			// 云函数只认云端 user-co 签发的 token：优先恢复持久化的云端 token；
			// 没有（纯本地 / demo / 尚未同步）时回退本地 token，由服务端返回 NOT_LOGIN 引导重新登录。
			const headerToken = this.cloudToken || this.token
			if (headerToken) {
				// 同步自定义请求头，供云函数鉴权（setCustomClientInfo 是正确 API）
				applyCloudToken(headerToken)
			}
		},

		/**
		 * 邮箱 / 用户名 + 密码登录（默认走本地账号服务，无需 uniCloud 云空间）。
		 * 云端账号请用 loginCloud（关联并部署 uniCloud 后可切换）。
		 */
		async login(username, password) {
			// 公网托管 H5：没有本机 Python 账号服务，直接走云端 user-co（账号/数据按用户隔离）。
			// 本地开发（localhost / 局域网）仍走下方原有「本地账号 + 自动打通云端」逻辑，保持不变。
			if (isPublicH5()) {
				return this.loginCloudPublic(username, password)
			}
			const data = await authApi.login(username, password)
			this.setSession(data)
			// 本地账号与云端 user-co 是两套独立用户库；若云端可用，用同一账号密码
			// 自动注册/登录云端，使云函数（文献/AI/数据集/报告等）也能识别本次会话。
			await this.syncCloudSession(username, password)
			return data
		},
		async register(username, password, nickname) {
			// 公网托管 H5：直接在云端 user-co 注册（不依赖本机 Python 服务）。
			if (isPublicH5()) {
				return this.registerCloudPublic(username, password, nickname)
			}
			const data = await authApi.register(username, password, nickname)
			this.setSession(data)
			await this.syncCloudSession(username, password, nickname)
			return data
		},

		/**
		 * 公网 H5 专用：纯云端账号登录 / 注册。
		 * 云端 user-co 签发的 token 同时作为会话 token 与云函数鉴权 token，
		 * 并持久化 cloudToken，保证 isLogin、路由与所有云函数请求头一致。
		 * 不改动本地开发使用的 loginCloud / registerCloud / syncCloudSession。
		 */
		async loginCloudPublic(username, password) {
			const data = await callCo('user-co', 'login', { username, password }, { loading: true, loadingText: '登录中…' })
			this.applyCloudSession(data)
			return data
		},
		async registerCloudPublic(username, password, nickname) {
			const data = await callCo(
				'user-co',
				'register',
				{ username, password, nickname: nickname || username },
				{ loading: true, loadingText: '注册中…' }
			)
			this.applyCloudSession(data)
			return data
		},
		applyCloudSession(data) {
			// setSession 会写入 token/userInfo、持久化并注入云函数请求头；
			// 云端 token 同时冗余到 cloudToken，restore() 后云函数鉴权头优先使用它。
			this.setSession(data)
			this.cloudToken = data.token
			this.cloudUserInfo = data.userInfo || null
			storage.set('cloudToken', data.token)
			storage.set('cloudUserInfo', this.cloudUserInfo)
		},

		/**
		 * 本地登录后自动打通云端：优先登录云端账号；若云端尚未注册则自动注册。
		 * 云端未关联 / 未部署 / 网络异常时静默降级（本地账号仍可使用 Python 统计等功能），
		 * 不阻断登录流程。
		 */
		async syncCloudSession(username, password, nickname = '') {
			try {
				let cloudData = null
				try {
					cloudData = await callCo('user-co', 'login', { username, password }, { silent: true })
				} catch (e) {
					if (e?.code === 'USER_NOT_FOUND') {
						cloudData = await callCo(
							'user-co',
							'register',
							{ username, password, nickname: nickname || username },
							{ silent: true }
						)
					} else {
						throw e
					}
				}
				if (cloudData && cloudData.token) {
					// 云端 token 仅用于云函数鉴权；本地会话仍保留本地 token 与本地资料。
					// 必须持久化到 storage，否则刷新 / 重开页面后 restore() 会丢失云端登录态。
					applyCloudToken(cloudData.token)
					this.cloudToken = cloudData.token
					this.cloudUserInfo = cloudData.userInfo || null
					storage.set('cloudToken', cloudData.token)
					storage.set('cloudUserInfo', this.cloudUserInfo)
				}
			} catch (e) {
				// 云端不可用（未关联空间 / 云函数未部署 / 网络问题）时不影响本地登录。
				// 若云端明确拒绝凭证（账号存在但密码不一致 / 被停用），清除可能失效的旧云端 token，
				// 避免刷新后一直用坏 token；其它临时错误保留旧 token，等待下次登录 / 网络恢复。
				if (e?.code === 'BAD_CREDENTIALS' || e?.code === 'USER_DISABLED') {
					this.cloudToken = ''
					this.cloudUserInfo = null
					storage.remove('cloudToken')
					storage.remove('cloudUserInfo')
				}
			}
		},

		/** 云端 uniCloud 账号登录（保留：关联空间并上传 user-co 后使用） */
		async loginCloud(username, password) {
			const data = await callCo('user-co', 'login', { username, password }, { loading: true, loadingText: '登录中…' })
			this.setSession(data)
			return data
		},
		async registerCloud(username, password, nickname) {
			const data = await callCo('user-co', 'register', { username, password, nickname }, { loading: true, loadingText: '注册中…' })
			this.setSession(data)
			return data
		},

		/**
		 * 本地演示模式：未关联 uniCloud 云服务空间时，允许直接进入浏览界面。
		 * 仅写入本机会话（token 以 local-demo- 开头），不调用任何云端接口；
		 * 文献库 / AI / 云同步等云端功能仍需关联并部署 uniCloud 后才能使用，
		 * 本地 Python 统计服务（数据规律、数据特点、描述统计等）不受影响。
		 */
		loginDemo() {
			const now = Date.now()
			const demoUser = {
				_id: 'local-demo-user',
				username: 'demo',
				nickname: '演示用户（本地模式）',
				avatar: '',
				role: 'demo',
				status: 'active',
				demo: true,
				authProvider: 'demo',
				settings: { privacy: { deidentify: true } },
				created_at: now,
				last_login_at: now
			}
			this.setSession({ token: 'local-demo-token-' + now, userInfo: demoUser })
			return demoUser
		},

		async logout() {
			// 本地账号服务：使当前 token 失效（失败也继续清除本地会话）
			try {
				await authApi.logout()
			} catch (e) {
				/* 本地服务未启动时忽略 */
			}
			// 云端账号：尝试让云端 token 失效（未关联 / 未部署时会快速失败，忽略）
			try {
				await callCo('user-co', 'logout', {}, { silent: true })
			} catch (e) {
				/* 即使云端失败也清除本地会话 */
			}
			this.token = ''
			this.userInfo = null
			this.cloudToken = ''
			this.cloudUserInfo = null
			storage.remove('token')
			storage.remove('userInfo')
			storage.remove('cloudToken')
			storage.remove('cloudUserInfo')
			applyCloudToken('')
			uni.reLaunch({ url: '/pages/login/index' })
		},

		async refreshProfile() {
			if (!this.token) return null
			// 演示账号不请求服务端
			if (this.userInfo?.demo || String(this.token).startsWith('local-demo-token-')) {
				return this.userInfo
			}
			// 本地账号优先
			if (this.userInfo?.authProvider === 'local') {
				try {
					const data = await authApi.me()
					if (data?.userInfo) {
						this.userInfo = data.userInfo
						storage.set('userInfo', data.userInfo)
						return data.userInfo
					}
				} catch (e) {
					/* token 失效等情况回退到云端 / 本地缓存 */
				}
			}
			// 回退云端
			try {
				const data = await callCo('user-co', 'getProfile', {}, { silent: true })
				if (data) {
					this.userInfo = data
					storage.set('userInfo', data)
				}
				return data
			} catch (e) {
				return null
			}
		},

		async updateProfile(patch) {
			const data = await callCo('user-co', 'updateProfile', patch, { loading: true, loadingText: '保存中…' })
			this.userInfo = { ...this.userInfo, ...data }
			storage.set('userInfo', this.userInfo)
			return data
		},

		setSession(data) {
			const info = data.userInfo || {}
			if (!info.authProvider) {
				info.authProvider =
					info.demo || String(data.token || '').startsWith('local-demo-token-') ? 'demo' : 'cloud'
			}
			this.token = data.token
			this.userInfo = info
			storage.set('token', data.token)
			storage.set('userInfo', info)
			applyCloudToken(data.token)
		}
	}
})
