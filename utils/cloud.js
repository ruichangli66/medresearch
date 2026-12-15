/**
 * uniCloud 云对象统一调用封装。
 * - 统一错误码、超时、重试（仅对幂等查询类方法自动重试）
 * - 统一 loading / 错误提示（可关闭）
 * - 不向前端暴露任何密钥；身份由服务端 uni-id 校验
 *
 * 用法：
 *   import { callCo } from '@/utils/cloud'
 *   const data = await callCo('literature-co', 'getStats', {})
 */

// 云对象实例缓存
const coCache = {}

export function getCo(name) {
	if (!coCache[name]) {
		// #ifdef H5 || APP-PLUS || MP-WEIXIN
		if (typeof uniCloud === 'undefined' || !uniCloud || typeof uniCloud.importObject !== 'function') {
			const err0 = new Error('uniCloud 服务空间尚未关联，请先在 HBuilderX 中关联云服务空间后再使用该功能')
			err0.code = 'SPACE_NOT_LINKED'
			throw err0
		}
		const co = uniCloud.importObject(name, {
			customUI: true, // 关闭默认错误弹窗，由本封装统一处理
			timeout: 60000
		})
		// 未关联云服务空间（或 CLI 命令行运行且未配置 spaceInfo）时，
		// uni-cloud SDK 会返回 undefined；此处显式抛出可识别错误，
		// 避免后续 co[method] 抛出难懂的 “Cannot read properties of undefined”。
		if (!co || typeof co !== 'object') {
			const err = new Error('uniCloud 服务空间尚未关联，请先在 HBuilderX 中关联云服务空间后再使用该功能')
			err.code = 'SPACE_NOT_LINKED'
			throw err
		}
		coCache[name] = co
		// #endif
	}
	return coCache[name]
}

/**
 * 调用云对象方法
 * @param {string} coName 云对象名，如 literature-co
 * @param {string} method 方法名
 * @param {object} params 参数
 * @param {object} options { loading, loadingText, silent, retry, retryDelay }
 */
export async function callCo(coName, method, params = {}, options = {}) {
	const {
		loading = false,
		loadingText = '加载中…',
		silent = false,
		retry = 0,
		retryDelay = 800
	} = options

	if (loading) {
		uni.showLoading({ title: loadingText, mask: true })
	}

	let lastErr = null
	const attempts = retry + 1
	for (let i = 0; i < attempts; i++) {
		try {
			const co = getCo(coName)
			const res = await co[method](params)
			if (loading) uni.hideLoading()

			// 云对象统一返回 { code:0, data, message } 或直接返回数据
			if (res && typeof res === 'object' && 'code' in res) {
				if (res.code === 0 || res.code === 200) {
					return res.data !== undefined ? res.data : res
				}
				const err = new Error(res.message || '服务异常')
				err.code = res.code
				err.raw = res
				throw err
			}
			return res
		} catch (err) {
			lastErr = err
			const retriable =
				i < attempts - 1 &&
				(err.code === 'TIMEOUT' ||
					err.errCode === 'TIMEOUT' ||
					/timeout|network|网络|超时/i.test(err.message || ''))
			if (!retriable) break
			await new Promise((r) => setTimeout(r, retryDelay * (i + 1)))
		}
	}

	if (loading) uni.hideLoading()
	if (!silent) {
		const msg = friendlyError(lastErr)
		uni.showToast({ title: msg, icon: 'none', duration: 2600 })
	}
	throw lastErr
}

export function friendlyError(err) {
	if (!err) return '未知错误'
	const code = err.code || err.errCode
	const map = {
		UNI_ID_TOKEN_INVALID: '登录已过期，请重新登录',
		UNI_ID_CHECK_TOKEN_FAIL: '登录状态失效，请重新登录',
		NOT_LOGIN: '登录状态未同步到云端，请退出后重新登录（或在“我的”页重新检测）',
		NO_PERMISSION: '没有权限执行该操作',
		SPACE_NOT_LINKED: 'uniCloud 服务空间尚未关联，请先在 HBuilderX 中关联',
		AI_NOT_CONFIGURED: '你还没有配置自己的 DeepSeek API Key，请在「我的 → 配置 AI Key」中填写（每人使用各自的 Key）',
		PY_SERVICE_OFFLINE: '本地统计服务未启动，请先运行 Python 统计服务',
		FILE_TOO_LARGE: '文件大小超出限制',
		UNSUPPORTED_FILE: '不支持的文件格式'
	}
	if (map[code]) return map[code]
	// 云函数不存在 / 未部署（本地调试或云端均可能返回这类错误）
	const rawMsg = String(err.message || '')
	if (/cloudfunction|云函数|FunctionName|not found|不存在|找不到|ENOENT|404/i.test(rawMsg)) {
		return '云端服务尚未部署该功能，请在 HBuilderX 中上传对应云函数后重试'
	}
	if (err.message) return err.message
	return '网络异常，请稍后重试'
}

/**
 * 上传文件到 uniCloud 云存储（私有目录 medresearch/...）
 * 注意：H5 浏览器直传云存储会遇到云存储域名 CORS 预检失败
 * （PreflightMissingAllowOriginHeader），且 HBuilderX 本地云函数调试运行时不代理该请求。
 * 因此 H5 端优先使用 uploadFileViaCo（base64 经云对象，由云函数服务端 SDK 落盘）；
 * 本函数保留给 App / 小程序等原生端（它们的 uniCloud.uploadFile 不受浏览器 CORS 限制）。
 * @param {string} filePath 本地临时文件路径
 * @param {string} cloudPath 云端路径，如 medresearch/literature/xxx.pdf
 */
export function uploadFile(filePath, cloudPath, onProgress) {
	return new Promise((resolve, reject) => {
		if (!uniCloud || typeof uniCloud.uploadFile !== 'function') {
			const err = new Error('uniCloud 服务空间尚未关联，请先在 HBuilderX 中关联云服务空间后再上传文件')
			err.code = 'SPACE_NOT_LINKED'
			reject(err)
			return
		}
		const task = uniCloud.uploadFile({
			filePath,
			cloudPath,
			onUploadProgress: (p) => {
				if (onProgress) onProgress(p.progress || 0)
			},
			success: (res) => resolve(res),
			fail: (err) => reject(err)
		})
		return task
	})
}

/**
 * 把浏览器 File / Blob 读取为 base64 字符串（不含 data: 前缀）。
 * H5 端 uni.chooseFile 回调的 tempFile 可能带原生 File；若只有 blob URL，则 fetch 后读取。
 */
export function readFileAsBase64(fileOrPath) {
	return new Promise((resolve, reject) => {
		// #ifdef H5
		const readBlob = (blob) => {
			const reader = new FileReader()
			reader.onload = () => {
				const result = String(reader.result || '')
				const idx = result.indexOf(',')
				resolve(idx >= 0 ? result.slice(idx + 1) : result)
			}
			reader.onerror = () => reject(reader.error || new Error('文件读取失败'))
			reader.readAsDataURL(blob)
		}
		if (fileOrPath && typeof fileOrPath === 'object' && typeof fileOrPath.arrayBuffer === 'function') {
			readBlob(fileOrPath)
		} else if (typeof fileOrPath === 'string' && /^https?:|^blob:|^data:/.test(fileOrPath)) {
			fetch(fileOrPath)
				.then((r) => r.blob())
				.then(readBlob)
				.catch(reject)
		} else {
			reject(new Error('当前环境无法读取该文件，请改用 App / 小程序端或重新选择文件'))
		}
		// #endif
		// #ifndef H5
		// 非 H5 端不使用 base64 通道，交由原生 uploadFile
		reject(new Error('NON_H5_USE_NATIVE_UPLOAD'))
		// #endif
	})
}

/**
 * 经云对象上传文件（base64），由云函数用服务端 SDK 写入云存储，绕开浏览器 CORS。
 * @param {string} coName 云对象名，如 parser-co / dataset-co
 * @param {string} method 云对象上的上传方法名，如 uploadFileBase64
 * @param {object} payload { fileName, fileBase64, cloudPath? }
 * @param {function} onProgress 可选进度回调（base64 通道为一次性上传，仅模拟 0->90->100）
 * @returns {Promise<{fileID:string,size:number,cloudPath:string}>}
 */
export async function uploadFileViaCo(coName, method, payload, onProgress) {
	if (onProgress) onProgress(10)
	const res = await callCo(coName, method, payload, { silent: true })
	if (onProgress) onProgress(100)
	return res
}

export default { callCo, getCo, friendlyError, uploadFile, readFileAsBase64, uploadFileViaCo }
