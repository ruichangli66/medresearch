'use strict'

/**
 * 统一响应结构。
 * 成功：{ code: 0, message: 'success', data }
 * 失败：{ code: 业务错误码, message, data? }
 * 前端 utils/cloud.js 按 code===0 判定成功。
 */

class BizError extends Error {
	constructor(message, code = 'BIZ_ERROR', extra = {}) {
		super(message)
		this.name = 'BizError'
		this.code = code
		Object.assign(this, extra)
	}
}

function ok(data = null, message = 'success') {
	return { code: 0, message, data }
}

function fail(message = '服务异常', code = 'BIZ_ERROR', extra = {}) {
	return { code, message, ...extra }
}

/**
 * 云对象方法统一包装：捕获 BizError 与未知异常，避免堆栈直接暴露给前端。
 * 用法：module.exports = { async login(params) { return wrap(async () => {...}) } }
 */
async function wrap(handler) {
	try {
		const data = await handler()
		if (data && typeof data === 'object' && 'code' in data) return data
		return ok(data)
	} catch (err) {
		if (err instanceof BizError) {
			return fail(err.message, err.code, { detail: err.detail || undefined })
		}
		console.error('[mr-common][unhandled]', err)
		return fail(err?.message || '服务器内部错误', err?.code || 'INTERNAL_ERROR')
	}
}

module.exports = { BizError, ok, fail, wrap }
