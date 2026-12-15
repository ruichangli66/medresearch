'use strict'

/**
 * 统一大模型客户端（第一阶段：DeepSeek，OpenAI 兼容协议）。
 * - 密钥只从服务端配置读取，前端永远拿不到
 * - 超时控制、429/5xx 指数退避重试、实例级限流
 * - 相同请求内容缓存（ai_cache 集合，7 天），避免重复分析相同内容
 * - 支持 JSON 结构化输出；模型输出解析失败时自动修复重试一次
 * - 调用前做直接标识符检测并记录日志（隐私合规）
 * 后续切换其他模型只需在 config 中更换 provider/baseUrl/model。
 */
const https = require('https')
const { URL } = require('url')
const { getAiConfig } = require('./config')
const { sha256, now, sleep, detectSensitive } = require('./util')
const { BizError } = require('./response')

function postJson(urlStr, headers, body, timeoutMs) {
	return new Promise((resolve, reject) => {
		const u = new URL(urlStr)
		const data = JSON.stringify(body)
		const req = https.request(
			{
				hostname: u.hostname,
				port: u.port || 443,
				path: u.pathname + u.search,
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Content-Length': Buffer.byteLength(data),
					...headers
				}
			},
			(res) => {
				const chunks = []
				res.on('data', (c) => chunks.push(c))
				res.on('end', () => {
					const text = Buffer.concat(chunks).toString('utf8')
					let json = null
					try {
						json = JSON.parse(text)
					} catch (e) {
						json = { raw: text }
					}
					resolve({ statusCode: res.statusCode, json, text })
				})
			}
		)
		req.on('error', reject)
		req.setTimeout(timeoutMs, () => {
			req.destroy(new Error('AI 请求超时'))
		})
		req.write(data)
		req.end()
	})
}

async function getCache(db, requestHash) {
	try {
		const res = await db
			.collection('ai_cache')
			.where({ request_hash: requestHash, expires_at: db.command.gt(now()) })
			.limit(1)
			.get()
		return res.data && res.data[0] ? res.data[0].response : null
	} catch (e) {
		return null
	}
}

async function setCache(db, requestHash, cacheKey, response) {
	try {
		await db.collection('ai_cache').add({
			cache_key: cacheKey || '',
			request_hash: requestHash,
			response,
			hits: 0,
			expires_at: now() + 7 * 24 * 3600 * 1000,
			created_at: now()
		})
	} catch (e) {
		/* 缓存失败不影响主流程 */
	}
}

/** 从模型输出中提取 JSON（兼容 ```json 代码块与前后多余文字） */
function parseJsonFromModel(content) {
	if (!content) throw new Error('模型返回为空')
	let text = String(content).trim()
	const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
	if (fence) text = fence[1].trim()
	const start = text.indexOf('{')
	const end = text.lastIndexOf('}')
	if (start !== -1 && end !== -1 && end > start) {
		text = text.slice(start, end + 1)
	}
	return JSON.parse(text)
}

/**
 * 统一对话入口
 * @param {object} opts
 * @param {Array} opts.messages OpenAI 风格消息数组
 * @param {string} [opts.model] 覆盖默认模型
 * @param {number} [opts.temperature]
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.responseFormat] 'json' 时要求 JSON 输出
 * @param {number} [opts.timeoutMs]
 * @param {string} [opts.cacheKey] 缓存业务键
 * @param {boolean} [opts.useCache]
 */
async function chat(opts) {
	const {
		db,
		uid = '',
		messages,
		model,
		temperature = 0.3,
		maxTokens = 4096,
		responseFormat = '',
		timeoutMs = 90000,
		cacheKey = '',
		useCache = true
	} = opts

	// 多用户隔离：传入 uid 时只使用该用户自己的 DeepSeek Key；未传（系统内部）才走公共配置
	const cfg = await getAiConfig(db, uid)
	if (!cfg.apiKey) {
		throw new BizError(
			'你还没有配置自己的 DeepSeek API Key，请在「我的 → 配置 AI Key」中填写（密钥仅保存在你的账号下，AI 调用消耗你自己的 DeepSeek 额度）',
			'AI_NOT_CONFIGURED'
		)
	}

	const finalModel = model || cfg.model
	const requestHash = sha256(
		JSON.stringify({ model: finalModel, messages, responseFormat, temperature, maxTokens })
	)

	if (useCache && cacheKey) {
		const cached = await getCache(db, requestHash)
		if (cached) return { ...cached, cached: true }
	}

	// 隐私合规：检测直接标识符并记录（不阻断，由用户负责去标识化）
	const allText = messages.map((m) => m.content || '').join('\n')
	const sensitive = detectSensitive(allText)
	if (sensitive.length) {
		console.warn('[aiClient] 发送内容中检测到可能的直接标识符：', sensitive.join('、'))
	}

	const body = {
		model: finalModel,
		messages,
		temperature,
		max_tokens: maxTokens,
		stream: false
	}
	if (responseFormat === 'json') body.response_format = { type: 'json_object' }

	let lastErr = null
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const { statusCode, json, text } = await postJson(
				cfg.baseUrl + '/chat/completions',
				{ Authorization: 'Bearer ' + cfg.apiKey },
				body,
				timeoutMs
			)
			if (statusCode === 200 && json.choices && json.choices[0] && json.choices[0].message) {
				const result = {
					content: json.choices[0].message.content,
					model: json.model || finalModel,
					usage: json.usage || {},
					finishReason: json.choices[0].finish_reason || ''
				}
				// 输出因 max_tokens 被截断（finish_reason=length）时内容不完整，
				// 绝不写入缓存，避免后续相同请求命中残缺 JSON 而反复解析失败。
				if (useCache && cacheKey && result.finishReason !== 'length') {
					await setCache(db, requestHash, cacheKey, result)
				}
				return result
			}
			if (statusCode === 429 || statusCode >= 500) {
				lastErr = new BizError(
					`AI 服务繁忙（HTTP ${statusCode}），已自动重试`,
					'AI_RATE_LIMIT'
				)
				await sleep(700 * Math.pow(2, attempt))
				continue
			}
			throw new BizError(
				(json && json.error && json.error.message) ||
					`AI 接口返回错误（HTTP ${statusCode}）：${String(text).slice(0, 300)}`,
				'AI_API_ERROR'
			)
		} catch (e) {
			lastErr = e
			if (e instanceof BizError && ['AI_API_ERROR', 'AI_NOT_CONFIGURED'].includes(e.code)) {
				throw e
			}
			if (attempt < 2) await sleep(700 * Math.pow(2, attempt))
		}
	}
	throw lastErr || new BizError('AI 调用失败，请稍后重试', 'AI_FAILED')
}

/** 要求 JSON 结构化结果的便捷封装，解析失败自动修复重试一次 */
async function chatJson(opts) {
	const result = await chat({ ...opts, responseFormat: 'json' })
	try {
		return { data: parseJsonFromModel(result.content), raw: result.content, usage: result.usage, model: result.model }
	} catch (e) {
		const repair = await chat({
			...opts,
			useCache: false,
			messages: [
				...opts.messages,
				{
					role: 'user',
					content:
						'你上一次的输出不是合法 JSON。请只输出一个合法 JSON 对象，不要包含 markdown 代码块或任何解释文字。'
				}
			]
		})
		return {
			data: parseJsonFromModel(repair.content),
			raw: repair.content,
			usage: repair.usage,
			model: repair.model
		}
	}
}

module.exports = { chat, chatJson, parseJsonFromModel }
