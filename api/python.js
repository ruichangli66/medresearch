/**
 * 本地 Python 统计服务客户端（FastAPI，默认 http://127.0.0.1:8765）。
 *
 * 开发期：H5 通过 manifest.json devServer 代理 /pyapi -> 127.0.0.1:8765，无跨域问题；
 * 其他端（App/小程序）：在设置页填写 Python 服务地址（需与手机同网段或部署到服务器）。
 *
 * 该服务只做真实统计计算，不接触 AI Key；医学数据默认不出本机。
 */
import { storage } from '@/utils/storage'

const DEFAULT_BASE = '/pyapi' // H5 开发代理；非 H5 端使用设置中的完整地址

export function getPyBase() {
	// #ifdef H5
	return DEFAULT_BASE
	// #endif
	// #ifndef H5
	return storage.get('pyServiceUrl', 'http://127.0.0.1:8765')
	// #endif
}

export async function request(path, options = {}) {
	const base = getPyBase()
	const url = base + path
	const timeout = options.timeout || 60000
	const method = options.method || 'GET'
	const headers = { ...(options.headers || {}) }
	const body = options.body

	// #ifdef H5
	// H5：使用浏览器 fetch + AbortController 超时（开发期经 /pyapi 代理，无跨域）
	if (body && !(typeof FormData !== 'undefined' && body instanceof FormData)) {
		headers['Content-Type'] = headers['Content-Type'] || 'application/json'
	}
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), timeout)
	try {
		const res = await fetch(url, { method, headers, body, signal: controller.signal })
		const text = await res.text()
		let data
		try {
			data = text ? JSON.parse(text) : {}
		} catch (e) {
			data = { raw: text }
		}
		if (!res.ok) {
			const err = new Error(data?.detail || data?.message || `Python 服务错误 ${res.status}`)
			err.status = res.status
			err.data = data
			throw err
		}
		return data
	} finally {
		clearTimeout(timer)
	}
	// #endif

	// #ifndef H5
	// 小程序 / App：使用 uni.request（这些端没有全局 fetch）
	if (body) headers['Content-Type'] = headers['Content-Type'] || 'application/json'
	return new Promise((resolve, reject) => {
		uni.request({
			url,
			method,
			timeout,
			header: headers,
			data: body || undefined,
			success: (res) => {
				const status = res.statusCode
				let data = res.data
				if (typeof data === 'string') {
					try {
						data = JSON.parse(data)
					} catch (e) {
						data = { raw: data }
					}
				}
				if (status < 200 || status >= 300) {
					const err = new Error(data?.detail || data?.message || `Python 服务错误 ${status}`)
					err.status = status
					err.data = data
					reject(err)
					return
				}
				resolve(data)
			},
			fail: (err) => {
				const e = new Error(err?.errMsg || 'Python 服务请求失败（请检查服务地址与网络）')
				e.cause = err
				reject(e)
			}
		})
	})
	// #endif
}

export const pythonApi = {
	// 健康检查（设置页状态灯）
	health: () => request('/health', { timeout: 5000 }),
	// 上传数据文件并解析（multipart）
	uploadDataset: (filePath, fileName) => {
		// #ifdef H5
		return new Promise((resolve, reject) => {
			// H5 端 filePath 可能是 blob URL，需转 File
			fetch(filePath)
				.then((r) => r.blob())
				.then((blob) => {
					const fd = new FormData()
					fd.append('file', new File([blob], fileName))
					return request('/api/datasets/upload', { method: 'POST', body: fd })
				})
				.then(resolve)
				.catch(reject)
		})
		// #endif
		// #ifndef H5
		return new Promise((resolve, reject) => {
			uni.uploadFile({
				url: getPyBase() + '/api/datasets/upload',
				filePath,
				name: 'file',
				success: (res) => {
					try {
						resolve(JSON.parse(res.data))
					} catch (e) {
						reject(new Error('解析响应失败'))
					}
				},
				fail: reject
			})
		})
		// #endif
	},
	// 数据质量检查
	quality: (datasetId) => request(`/api/datasets/${datasetId}/quality`),
	// 描述性统计
	descriptive: (datasetId, columns) =>
		request(`/api/datasets/${datasetId}/descriptive`, {
			method: 'POST',
			body: JSON.stringify({ columns })
		}),
	// 推断性统计
	runTest: (payload) =>
		request('/api/statistics/test', { method: 'POST', body: JSON.stringify(payload) }),
	// 图表数据
	chartData: (payload) =>
		request('/api/statistics/chart', { method: 'POST', body: JSON.stringify(payload) }),
	// 数据规律与特点自动发现（分布/相关/组间差异/分类关联/缺失/异常，真实计算）
	patterns: (payload) =>
		request('/api/statistics/patterns', { method: 'POST', body: JSON.stringify(payload), timeout: 120000 })
}

export default pythonApi
