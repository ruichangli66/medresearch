'use strict'

/**
 * 通用工具：ID、时间、分页、脱敏、哈希。
 * 不依赖任何第三方包，保证云函数部署时无需额外 npm 安装。
 */
const crypto = require('crypto')

function now() {
	return Date.now()
}

function genId(prefix = 'id') {
	return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(6).toString('hex')}`
}

function randomToken(bytes = 32) {
	return crypto.randomBytes(bytes).toString('hex')
}

function sha256(text) {
	return crypto.createHash('sha256').update(String(text)).digest('hex')
}

function hashPassword(password, salt) {
	// scrypt 加盐哈希，防止彩虹表
	return crypto.scryptSync(String(password), salt, 64).toString('hex')
}

function genSalt() {
	return crypto.randomBytes(16).toString('hex')
}

function safeFileName(name) {
	return String(name || 'file').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 180)
}

function paginate(page, pageSize) {
	const p = Math.max(1, parseInt(page, 10) || 1)
	const ps = Math.min(100, Math.max(1, parseInt(pageSize, 10) || 20))
	return { skip: (p - 1) * ps, limit: ps, page: p, pageSize: ps }
}

function maskKey(key) {
	if (!key) return ''
	const s = String(key)
	if (s.length <= 10) return '****'
	return s.slice(0, 6) + '****' + s.slice(-4)
}

function clamp(n, min, max) {
	return Math.min(max, Math.max(min, n))
}

function deepMerge(target, source) {
	if (!source) return target
	Object.keys(source).forEach((k) => {
		if (source[k] && typeof source[k] === 'object' && !Array.isArray(source[k]) && target[k] && typeof target[k] === 'object') {
			deepMerge(target[k], source[k])
		} else {
			target[k] = source[k]
		}
	})
	return target
}

/** 简单手机号/身份证检测，用于上传 AI 前的隐私告警（不阻断，仅记录） */
function detectSensitive(text) {
	const hits = []
	const s = String(text || '')
	if (/1[3-9]\d{9}/.test(s)) hits.push('手机号')
	if (/\d{17}[\dXx]/.test(s)) hits.push('身份证号')
	if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) hits.push('邮箱')
	return hits
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 转义正则特殊字符，防止用户输入被当作正则语法 */
function escapeRegExp(s) {
	return String(s == null ? '' : s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

module.exports = {
	now,
	genId,
	randomToken,
	sha256,
	hashPassword,
	genSalt,
	safeFileName,
	paginate,
	maskKey,
	clamp,
	deepMerge,
	detectSensitive,
	sleep,
	escapeRegExp
}
