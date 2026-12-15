'use strict'

/**
 * 服务端配置读取。
 * 优先级（高 -> 低）：
 *   1. 云函数环境变量（uniCloud 控制台 / 云函数配置，推荐用于 API Key）
 *   2. 数据库 config 集合（设置页提交，服务端加密存储，前端不可读明文）
 *   3. 公共模块目录下 config.json（仅本地开发，已被 .gitignore 忽略）
 *
 * 严禁把真实 Key 写入前端代码或提交到仓库。
 */
const fs = require('fs')
const path = require('path')

let fileConfig = {}
try {
	const p = path.join(__dirname, 'config.json')
	if (fs.existsSync(p)) fileConfig = JSON.parse(fs.readFileSync(p, 'utf8'))
} catch (e) {
	fileConfig = {}
}

async function getDbConfig(db, key) {
	try {
		const res = await db.collection('config').where({ key }).limit(1).get()
		return res.data && res.data[0] ? res.data[0].value : null
	} catch (e) {
		// config 集合尚未创建时不阻断主流程
		return null
	}
}

/**
 * 读取某个用户自己的 DeepSeek Key（多用户隔离：每人在「我的 → 配置 AI Key」保存到 users.ai_api_key）。
 * 仅云函数服务端读取；前端永远拿不到明文（users.schema.json 对前端全 false，返回走 sanitizeUser 白名单）。
 */
async function getUserApiKey(db, uid) {
	if (!uid) return ''
	try {
		const res = await db.collection('users').doc(uid).field({ ai_api_key: true }).get()
		const u = res.data && res.data[0]
		return (u && typeof u.ai_api_key === 'string' && u.ai_api_key) || ''
	} catch (e) {
		// users 表 / 字段异常时不阻断主流程，按未配置处理
		return ''
	}
}

/**
 * DeepSeek / 统一模型配置。
 * 多用户规则（v0.3.3）：
 *  - 传入 uid（正常登录用户，或带 user_id 的异步任务）：只使用该用户自己的 Key；
 *    本人未配置时返回空 apiKey（由调用方抛 AI_NOT_CONFIGURED 引导其填写自己的 Key），
 *    【不再回退到全局公共 Key / 环境变量】，避免老师、同学使用时消耗平台所有者的额度。
 *  - 不传 uid（仅系统内部后台任务）：默认同样返回空，必须显式设置 MR_ALLOW_GLOBAL_KEY=true 才允许读取全局 Key，
 *    确保任何用户请求都不可能消耗平台所有者的额度。
 * @returns {Promise<{apiKey:string, baseUrl:string, model:string, provider:string, configSource:string}>}
 */
async function getAiConfig(db, uid) {
	const baseUrl = (
		process.env.DEEPSEEK_BASE_URL ||
		fileConfig.deepseek?.baseUrl ||
		'https://api.deepseek.com'
	).replace(/\/$/, '')
	const model =
		process.env.DEEPSEEK_MODEL ||
		fileConfig.deepseek?.model ||
		'deepseek-chat'
	const provider = process.env.MR_AI_PROVIDER || fileConfig.ai?.provider || 'deepseek'

	// 1) 优先：当前登录用户自己的 Key
	if (uid) {
		const userKey = await getUserApiKey(db, uid)
		if (userKey) {
			return { apiKey: userKey, baseUrl, model, provider, configSource: 'user' }
		}
		// 已登录但本人未配置：不使用任何公共 Key，明确返回未配置
		return { apiKey: '', baseUrl, model, provider, configSource: 'none' }
	}

	// 2) 无用户上下文（仅系统内部后台任务）：默认【不允许】使用任何公共 / 全局 Key，
	//    必须显式设置环境变量 MR_ALLOW_GLOBAL_KEY=true 才放开，避免任何用户请求意外消耗平台所有者额度。
	if (process.env.MR_ALLOW_GLOBAL_KEY !== 'true') {
		return { apiKey: '', baseUrl, model, provider, configSource: 'none' }
	}
	const apiKey =
		process.env.DEEPSEEK_API_KEY ||
		process.env.MR_AI_API_KEY ||
		fileConfig.deepseek?.apiKey ||
		(await getDbConfig(db, 'deepseek_api_key')) ||
		''
	const configSource = process.env.DEEPSEEK_API_KEY || process.env.MR_AI_API_KEY
		? 'env'
		: fileConfig.deepseek?.apiKey
			? 'file'
			: (await getDbConfig(db, 'deepseek_api_key'))
				? 'config'
				: 'none'
	return { apiKey, baseUrl, model, provider, configSource }
}

/** Python 统计服务地址（云端部署后配置；本地开发由前端直连 127.0.0.1:8765） */
async function getPythonServiceUrl(db) {
	return (
		process.env.PY_SERVICE_URL ||
		fileConfig.python?.baseUrl ||
		(await getDbConfig(db, 'python_service_url')) ||
		''
	)
}

/** 模型配置状态（供前端展示，绝不返回明文 Key）；传入 uid 时返回该用户自己的配置状态 */
async function getAiStatus(db, uid) {
	const cfg = await getAiConfig(db, uid)
	const { maskKey } = require('./util')
	return {
		provider: cfg.provider,
		model: cfg.model,
		configured: !!cfg.apiKey,
		maskedKey: cfg.apiKey ? maskKey(cfg.apiKey) : '',
		baseUrl: cfg.baseUrl,
		configSource: cfg.configSource || 'none',
		source: cfg.configSource || 'none'
	}
}

module.exports = { getAiConfig, getAiStatus, getUserApiKey, getPythonServiceUrl, getDbConfig, fileConfig }
