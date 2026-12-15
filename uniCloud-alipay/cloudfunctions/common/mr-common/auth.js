'use strict'

/**
 * 服务端身份鉴权。
 * 身份只来自服务端校验的 Token（请求头 x-mr-token），
 * 绝不信任前端业务参数里传入的 user_id。
 *
 * 说明：当前使用自建 Token（scrypt 密码哈希 + 随机 Token 哈希入库），
 * users 集合字段与 uni-id 兼容；后续可平滑切换官方 uni-id-co / uni-id-common。
 */
const { sha256 } = require('./util')
const { BizError } = require('./response')

function extractToken(clientInfo) {
	if (!clientInfo) return ''
	const h = clientInfo.customHeader || clientInfo.customHeaders || {}
	return (
		h['x-mr-token'] ||
		h['X-MR-Token'] ||
		clientInfo.xMrToken ||
		clientInfo['x-mr-token'] ||
		clientInfo.uniIdToken ||
		''
	)
}

async function getUserByToken(db, token) {
	if (!token) return null
	const tokenHash = sha256(token)
	const res = await db
		.collection('users')
		.where({ token_hash: tokenHash })
		.limit(1)
		.get()
	const user = res.data && res.data[0]
	if (!user) return null
	if (user.token_expire && user.token_expire < Date.now()) return null
	if (user.status === 'disabled') return null
	return user
}

/** 必须登录，否则抛 NOT_LOGIN */
async function requireAuth(clientInfo, db) {
	const token = extractToken(clientInfo)
	const user = await getUserByToken(db, token)
	if (!user) {
		throw new BizError('请先登录后再操作', 'NOT_LOGIN')
	}
	return { uid: user._id, user, token }
}

/** 可选登录：未登录返回 null，不抛错（用于公开统计等场景） */
async function optionalAuth(clientInfo, db) {
	try {
		return await requireAuth(clientInfo, db)
	} catch (e) {
		return null
	}
}

/** 校验资源归属，防止越权访问他人数据 */
function assertOwner(doc, uid) {
	if (!doc) throw new BizError('资源不存在', 'NOT_FOUND')
	if (doc.user_id !== uid) throw new BizError('无权访问该资源', 'NO_PERMISSION')
	return doc
}

module.exports = { extractToken, getUserByToken, requireAuth, optionalAuth, assertOwner }
