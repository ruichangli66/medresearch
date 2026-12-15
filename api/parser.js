import { callCo, uploadFile, readFileAsBase64, uploadFileViaCo } from '@/utils/cloud'

/**
 * 文献解析 API（异步任务）。
 * 流程：前端上传 PDF 到云存储 -> 创建解析任务 -> 轮询任务 -> 读取结构化结果。
 *
 * 上传通道：
 * - H5：浏览器直传云存储会被 CORS 拦截，改为 base64 经 parser-co.uploadFileBase64
 *   由云函数服务端 SDK 落盘（绕开浏览器跨域）；
 * - App / 小程序：使用 uniCloud.uploadFile 原生直传。
 */
export const parserApi = {
	/**
	 * 上传 PDF 并创建解析任务
	 * @param {string|File} filePath uni.chooseFile/chooseMessageFile 得到的临时路径（H5 也可传原生 File）
	 * @param {string} fileName 原始文件名
	 * @param {function} onProgress 上传进度 0-100
	 * @param {File} [rawFile] H5 端可选的原生 File 对象（优先用于读取 base64）
	 */
	async uploadAndParse(filePath, fileName, onProgress, rawFile) {
		let fileID, fileSize
		// #ifdef H5
		const base64 = await readFileAsBase64(rawFile || filePath)
		const up = await uploadFileViaCo(
			'parser-co',
			'uploadFileBase64',
			{ fileName, fileBase64: base64 },
			onProgress
		)
		fileID = up.fileID
		fileSize = up.size || 0
		// #endif
		// #ifndef H5
		const cloudPath = `medresearch/literature/${Date.now()}_${fileName.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')}`
		const upNative = await uploadFile(filePath, cloudPath, onProgress)
		fileID = upNative.fileID
		fileSize = upNative.size || 0
		// #endif
		return callCo(
			'parser-co',
			'createParseTask',
			{ fileID, fileName, fileSize },
			{ loading: true, loadingText: '创建解析任务…' }
		)
	},
	createParseTask: (payload) => callCo('parser-co', 'createParseTask', payload),
	getTask: (taskId) => callCo('parser-co', 'getTask', { taskId }, { silent: true }),
	listTasks: (params = {}) => callCo('parser-co', 'listTasks', params, { silent: true }),
	cancel: (taskId) => callCo('parser-co', 'cancel', { taskId }),
	// 手动续跑（云函数超时拆分场景）
	resume: (taskId) => callCo('parser-co', 'resume', { taskId }, { silent: true }),
	// 按文献 ID 重新解析（AI 降级 / 配置新 Key 后重跑结构化）
	reparse: (literatureId) =>
		callCo('parser-co', 'reparse', { literatureId }, { loading: true, loadingText: '正在重新解析…' }),
	// 解析结果（含 A-I 全部板块与原文溯源）
	getResult: (literatureId) =>
		callCo('parser-co', 'getResult', { literatureId }, { silent: true })
}

export default parserApi
