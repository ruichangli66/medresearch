import { callCo } from '@/utils/cloud'

/**
 * 科研报告 API：报告生成、列表、详情、导出。
 * 第一阶段导出：HTML 报告（可浏览器打印为 PDF）+ Word 兼容 .doc；
 * 服务端 docx/pdf 生成在后续阶段接入。
 */
export const reportApi = {
	list: (params = {}) => callCo('report-co', 'list', params, { silent: true }),
	// 注意：后端 report-co 统一使用 reportId 作为主键参数
	get: (reportId) => callCo('report-co', 'get', { reportId }, { silent: true }),
	remove: (reportId) => callCo('report-co', 'remove', { reportId }, { loading: true, loadingText: '删除中…' }),
	// 导出下载地址（云存储私有文件，服务端签发临时 URL）
	getDownloadUrl: (reportId, format = 'md') =>
		callCo('report-co', 'getDownloadUrl', { reportId, format }, { silent: true }),
	// 报告模板列表
	listTemplates: () => callCo('report-co', 'listTemplates', {}, { silent: true })
}

export default reportApi
