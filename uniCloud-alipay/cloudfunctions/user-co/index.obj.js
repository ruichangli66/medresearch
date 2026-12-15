'use strict'

/**
 * user-co 用户云对象
 * 注册 / 登录 / 登出 / 资料 / 服务配置状态 / 服务端保存 AI Key / 删除我的全部数据
 * 身份由服务端 Token 校验，不信任前端传入的 user_id。
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

function sanitizeUser(u) {
	if (!u) return null
	return {
		_id: u._id,
		username: u.username,
		nickname: u.nickname || u.username,
		avatar: u.avatar || '',
		role: u.role || 'user',
		status: u.status || 'active',
		settings: u.settings || {},
		created_at: u.created_at,
		last_login_at: u.last_login_at
	}
}

const self = {
	/** 注册并直接登录 */
	async register(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const username = String(params.username || '').trim().toLowerCase()
			const password = String(params.password || '')
			const nickname = String(params.nickname || '').trim()
			if (!/^[a-z0-9_@.\-]{3,64}$/.test(username)) {
				throw new mr.BizError('账号需为 3-64 位字母、数字或 @ . _ -', 'INVALID_USERNAME')
			}
			if (password.length < 8) {
				throw new mr.BizError('密码长度至少 8 位', 'INVALID_PASSWORD')
			}
			const exist = await db.collection('users').where({ username }).limit(1).get()
			if (exist.data && exist.data.length) {
				throw new mr.BizError('该账号已注册，请直接登录', 'USER_EXISTS')
			}
			const salt = mr.genSalt()
			const now = mr.now()
			const token = mr.randomToken()
			const doc = {
				username,
				password_hash: mr.hashPassword(password, salt),
				password_salt: salt,
				token_hash: mr.sha256(token),
				token_expire: now + 30 * 24 * 3600 * 1000,
				nickname: nickname || username,
				avatar: '',
				role: 'user',
				status: 'active',
				settings: { privacy: { deidentify: true } },
				created_at: now,
				updated_at: now,
				last_login_at: now
			}
			const addRes = await db.collection('users').add(doc)
			return { token, userInfo: sanitizeUser({ ...doc, _id: addRes.id }) }
		})
	},

	/** 登录 */
	async login(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const username = String(params.username || '').trim().toLowerCase()
			const password = String(params.password || '')
			if (!username || !password) throw new mr.BizError('请输入账号和密码', 'MISSING_PARAMS')
			const res = await db.collection('users').where({ username }).limit(1).get()
			const user = res.data && res.data[0]
			if (!user) throw new mr.BizError('账号不存在，请先注册', 'USER_NOT_FOUND')
			if (user.status === 'disabled') throw new mr.BizError('账号已被停用', 'USER_DISABLED')
			const hash = mr.hashPassword(password, user.password_salt)
			if (hash !== user.password_hash) {
				throw new mr.BizError('账号或密码错误', 'BAD_CREDENTIALS')
			}
			const token = mr.randomToken()
			const now = mr.now()
			await db
				.collection('users')
				.doc(user._id)
				.update({
					token_hash: mr.sha256(token),
					token_expire: now + 30 * 24 * 3600 * 1000,
					last_login_at: now,
					updated_at: now
				})
			return { token, userInfo: sanitizeUser({ ...user, token_hash: mr.sha256(token) }) }
		})
	},

	/** 登出：使当前 Token 失效 */
	async logout() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			await db
				.collection('users')
				.doc(auth.uid)
				.update({ token_hash: '', token_expire: 0, updated_at: mr.now() })
			return { success: true }
		})
	},

	async getProfile() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			return sanitizeUser(auth.user)
		})
	},

	async updateProfile(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const patch = { updated_at: mr.now() }
			if (typeof params.nickname === 'string' && params.nickname.trim()) {
				patch.nickname = params.nickname.trim().slice(0, 20)
			}
			if (typeof params.avatar === 'string') patch.avatar = params.avatar
			if (params.settings && typeof params.settings === 'object') {
				patch.settings = mr.deepMerge(auth.user.settings || {}, params.settings)
			}
			await db.collection('users').doc(auth.uid).update(patch)
			const fresh = await db.collection('users').doc(auth.uid).get()
			return sanitizeUser(fresh.data[0])
		})
	},

	/** 服务端配置状态（不返回任何明文密钥）；登录时返回当前用户自己的 AI Key 状态 */
	async getConfigStatus() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.optionalAuth(clientInfo, db)
			const aiStatus = await mr.getAiStatus(db, auth ? auth.uid : '')
			const pyUrl = await mr.getPythonServiceUrl(db)
			return {
				cloud: true,
				ai: aiStatus,
				pythonService: { configured: !!pyUrl, baseUrl: pyUrl || '' },
				authenticated: !!auth
			}
		})
	},

	/**
	 * 保存【当前登录用户自己的】AI Key（写入 users.ai_api_key，仅该用户的云函数调用可读；
	 * 前端不回显明文，users.schema.json 对前端读写全关闭）。多用户各自独立、费用各自承担。
	 */
	async saveApiKey(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const apiKey = String(params.apiKey || '').trim()
			if (!/^sk-[A-Za-z0-9\-_]{16,}$/.test(apiKey)) {
				throw new mr.BizError('API Key 格式不正确（应以 sk- 开头）', 'INVALID_API_KEY')
			}
			const now = mr.now()
			await db.collection('users').doc(auth.uid).update({
				ai_api_key: apiKey,
				ai_api_key_updated_at: now,
				updated_at: now
			})
			return { saved: true, maskedKey: mr.maskKey(apiKey), scope: 'user' }
		})
	},

	/** 清除当前登录用户自己的 AI Key（不影响其他用户与系统公共配置） */
	async clearApiKey() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			await db.collection('users').doc(auth.uid).update({
				ai_api_key: '',
				ai_api_key_updated_at: 0,
				updated_at: mr.now()
			})
			return { cleared: true }
		})
	},

	/** 删除我的全部数据（危险操作，前端二次确认） */
	async deleteMyData() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const collections = [
				'literature',
				'literature_content',
				'literature_chunks',
				'research_projects',
				'datasets',
				'analysis_tasks',
				'analysis_results',
				'ai_conversations',
				'reports'
			]
			const deleted = {}
			for (const name of collections) {
				try {
					const res = await db.collection(name).where({ user_id: uid }).remove()
					deleted[name] = res.deleted || 0
				} catch (e) {
					deleted[name] = 'collection-missing'
				}
			}
			// 清除该用户的 AI 缓存关联（缓存按 hash 存储，不按用户，故不删）
			await db.collection('users').doc(uid).remove()
			return { success: true, deleted }
		})
	}
}

module.exports = self
