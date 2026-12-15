import { callCo, uploadFile, readFileAsBase64, uploadFileViaCo } from '@/utils/cloud'

/**
 * 科研数据集 API（Excel/CSV）。
 * 原始文件私有存储；解析后的元信息、字段、质量报告入库；清洗操作全程可追溯。
 *
 * 上传通道：H5 走 base64 经 dataset-co.uploadFileBase64（绕开浏览器云存储 CORS）；
 * App / 小程序走 uniCloud.uploadFile 原生直传。
 */
export const datasetApi = {
	async uploadAndImport(filePath, fileName, onProgress, rawFile) {
		let fileID, fileSize
		// #ifdef H5
		const base64 = await readFileAsBase64(rawFile || filePath)
		const up = await uploadFileViaCo(
			'dataset-co',
			'uploadFileBase64',
			{ fileName, fileBase64: base64 },
			onProgress
		)
		fileID = up.fileID
		fileSize = up.size || 0
		// #endif
		// #ifndef H5
		const cloudPath = `medresearch/datasets/${Date.now()}_${fileName.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')}`
		const upNative = await uploadFile(filePath, cloudPath, onProgress)
		fileID = upNative.fileID
		fileSize = upNative.size || 0
		// #endif
		return callCo(
			'dataset-co',
			'createDataset',
			{ fileID, fileName, fileSize },
			{ loading: true, loadingText: '导入数据中…' }
		)
	},
	list: (params = {}) => callCo('dataset-co', 'list', params, { silent: true }),
	getDetail: (id) => callCo('dataset-co', 'getDetail', { id }, { silent: true }),
	remove: (id) => callCo('dataset-co', 'remove', { id }, { loading: true, loadingText: '删除中…' }),
	rename: (id, name) => callCo('dataset-co', 'rename', { id, name }, { silent: true }),
	// 字段元信息修改（列名/类型），不直接改原始数据
	updateColumn: (id, columnName, patch) =>
		callCo('dataset-co', 'updateColumn', { id, columnName, patch }, { silent: true }),
	// 清洗动作（去重/缺失处理等），返回新数据集版本，保留操作日志
	applyCleanAction: (id, action, payload) =>
		callCo('dataset-co', 'applyCleanAction', { id, action, payload }, { loading: true, loadingText: '处理中…' }),
	getQualityReport: (id) => callCo('dataset-co', 'getQualityReport', { id }, { silent: true }),
	getPreview: (id, page = 1, pageSize = 20) =>
		callCo('dataset-co', 'getPreview', { id, page, pageSize }, { silent: true })
}

export default datasetApi
