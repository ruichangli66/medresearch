/**
 * 全局常量与枚举：任务状态、文献/数据类型、统计方法字典等。
 * 前端展示文案与后端 mr-common 保持一致。
 */

// 异步任务状态机
export const TASK_STATUS = {
	PENDING: 'pending',
	PROCESSING: 'processing',
	COMPLETED: 'completed',
	FAILED: 'failed',
	CANCELLED: 'cancelled'
}

export const TASK_STATUS_TEXT = {
	pending: '排队中',
	processing: '处理中',
	completed: '已完成',
	failed: '失败',
	cancelled: '已取消'
}

export const TASK_STATUS_COLOR = {
	pending: '#8fa09c',
	processing: '#2fb8a6',
	completed: '#3fa97a',
	failed: '#d96557',
	cancelled: '#8fa09c'
}

// 任务类型
export const TASK_TYPE = {
	LITERATURE_PARSE: 'literature_parse',
	PDF_EXTRACT: 'pdf_extract',
	DATA_IMPORT: 'data_import',
	DATA_QUALITY: 'data_quality',
	STATISTICS: 'statistics',
	JOINT_ANALYSIS: 'joint_analysis',
	REPORT_GENERATE: 'report_generate',
	AI_CHAT: 'ai_chat'
}

export const TASK_TYPE_TEXT = {
	literature_parse: '文献智能解析',
	pdf_extract: 'PDF 文本提取',
	data_import: '科研数据导入',
	data_quality: '数据质量检查',
	statistics: '统计分析',
	joint_analysis: '联合分析',
	report_generate: '科研报告生成',
	ai_chat: 'AI 助手对话'
}

// 文献解析各板块（与后端 parser-co 输出结构对应）
export const LITERATURE_SECTIONS = [
	{ key: 'basic', title: '基本信息', icon: 'doc' },
	{ key: 'background', title: '背景与目的', icon: 'target' },
	{ key: 'methods', title: '研究方法', icon: 'flask' },
	{ key: 'data', title: '实验数据', icon: 'chart' },
	{ key: 'stats', title: '统计方法分析', icon: 'sigma' },
	{ key: 'results', title: '结果与结论', icon: 'flag' },
	{ key: 'critique', title: '批判性分析', icon: 'shield' },
	{ key: 'evidence', title: '原文溯源', icon: 'link' }
]

// 统计方法字典（第一阶段 / 第二阶段）
export const STAT_METHODS = [
	{ value: 'independent_t', label: '独立样本 t 检验', phase: 1, type: 'two_group', data: '数值变量' },
	{ value: 'paired_t', label: '配对样本 t 检验', phase: 1, type: 'paired', data: '数值变量' },
	{ value: 'anova', label: '单因素方差分析', phase: 1, type: 'multi_group', data: '数值变量' },
	{ value: 'chi_square', label: '卡方检验', phase: 1, type: 'categorical', data: '分类变量' },
	{ value: 'fisher', label: 'Fisher 精确检验', phase: 1, type: 'categorical', data: '分类变量（小样本）' },
	{ value: 'mannwhitney', label: 'Mann-Whitney U 检验', phase: 1, type: 'two_group', data: '数值/有序（非参数）' },
	{ value: 'wilcoxon', label: 'Wilcoxon 符号秩检验', phase: 1, type: 'paired', data: '数值/有序（非参数）' },
	{ value: 'pearson', label: 'Pearson 相关分析', phase: 1, type: 'correlation', data: '双数值变量' },
	{ value: 'spearman', label: 'Spearman 相关分析', phase: 1, type: 'correlation', data: '数值/有序（非参数）' },
	{ value: 'linear_regression', label: '线性回归', phase: 2, type: 'regression', data: '数值结局' },
	{ value: 'logistic_regression', label: 'Logistic 回归', phase: 2, type: 'regression', data: '二分类结局' },
	{ value: 'cox_regression', label: 'Cox 比例风险回归', phase: 2, type: 'survival', data: '生存时间+事件' },
	{ value: 'kaplan_meier', label: 'Kaplan-Meier 生存分析', phase: 2, type: 'survival', data: '生存时间+事件' },
	{ value: 'roc_auc', label: 'ROC 曲线与 AUC', phase: 2, type: 'prediction', data: '预测概率+二分类结局' }
]

// 变量类型
export const FIELD_TYPES = {
	numeric: '数值变量',
	categorical: '分类变量',
	date: '日期变量',
	boolean: '布尔变量',
	text: '文本变量'
}

// 文献收藏分类
export const LITERATURE_CATEGORIES = [
	'脓毒症',
	'感染与炎症',
	'预后预测模型',
	'统计方法学',
	'临床研究设计',
	'其他'
]

// 隐私与数据合规提示
export const PRIVACY_NOTICE =
	'医学数据上传至外部 AI 服务（DeepSeek）前，建议先完成去标识化（移除姓名、住院号、手机号、身份证号等直接标识符）。平台不会将原始文件用于任何模型训练。'

export default {
	TASK_STATUS,
	TASK_STATUS_TEXT,
	TASK_STATUS_COLOR,
	TASK_TYPE,
	TASK_TYPE_TEXT,
	LITERATURE_SECTIONS,
	STAT_METHODS,
	FIELD_TYPES,
	LITERATURE_CATEGORIES,
	PRIVACY_NOTICE
}
