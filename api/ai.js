import { callCo } from '@/utils/cloud'

/**
 * AI 科研助手 API。
 * 所有模型调用都在服务端（ai-co）完成，前端不持有任何 API Key。
 * 统一模型接口，当前 provider=deepseek，后续可切换其他大模型。
 */
export const aiApi = {
	// 发送对话消息；context 携带当前选中文献/数据集，服务端优先使用
	chat: (payload) =>
		callCo('ai-co', 'chat', payload, { silent: true, retry: 1 }),
	listConversations: () => callCo('ai-co', 'listConversations', {}, { silent: true }),
	getConversation: (conversationId) =>
		callCo('ai-co', 'getConversation', { conversationId }, { silent: true }),
	deleteConversation: (conversationId) =>
		callCo('ai-co', 'deleteConversation', { conversationId }, { silent: true }),
	renameConversation: (conversationId, title) =>
		callCo('ai-co', 'renameConversation', { conversationId, title }, { silent: true }),
	// 服务端模型配置状态（仅返回是否配置、模型名、掩码 Key 等非敏感信息）
	getModelStatus: () => callCo('ai-co', 'getModelStatus', {}, { silent: true }),
	// 将 API Key 提交到服务端加密保存（前端不持久化明文，不写入代码）
	saveApiKey: (apiKey) =>
		callCo('ai-co', 'saveApiKey', { apiKey }, { loading: true, loadingText: '保存中…' }),
	// 生成科研报告（异步任务）
	generateReport: (payload) =>
		callCo('ai-co', 'generateReport', payload, { loading: true, loadingText: '提交报告生成…' })
}

export default aiApi
