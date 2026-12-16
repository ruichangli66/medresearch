<template>
	<mr-layout title="AI 科研助手" subtitle="文献解读 · 统计咨询 · 研究设计 · 报告写作（服务端调用 DeepSeek）">
		<view class="chat-shell">
			<!-- 工具条 -->
			<view class="chat-toolbar">
				<view class="tb-btn" @click="openConversations">
					<mr-icon name="library" :size="17" color="#1d9c8c" />
					<text class="tb-text">历史会话</text>
				</view>
				<view class="tb-title mr-ellipsis">{{ currentTitle || '新的科研对话' }}</view>
				<view class="tb-btn" @click="newConversation">
					<mr-icon name="plus" :size="17" color="#1d9c8c" />
					<text class="tb-text">新建</text>
				</view>
			</view>

			<!-- 模型状态 -->
			<view v-if="modelStatus && !modelStatus.configured" class="model-warn" @click="goSettings">
				<mr-icon name="key" :size="15" color="#d9932b" />
				<text class="mw-text">尚未配置 DeepSeek API Key，AI 对话不可用。点击前往「我的与设置」配置（Key 仅存服务端）。</text>
				<mr-icon name="chevronRight" :size="14" color="#d9932b" />
			</view>

			<!-- 上下文绑定 -->
			<view v-if="contextChips.length" class="context-bar">
				<text class="ctx-label">已绑定上下文：</text>
				<view v-for="c in contextChips" :key="c.key" class="ctx-chip">
					<mr-icon :name="c.icon" :size="12" color="#147a6e" />
					<text>{{ c.label }}</text>
					<view class="ctx-close" @click="clearContext(c.key)"><mr-icon name="close" :size="11" color="#147a6e" /></view>
				</view>
			</view>

			<!-- 消息区 -->
			<scroll-view scroll-y class="msg-scroll" :scroll-top="scrollTop" :scroll-with-animation="true">
				<view v-if="!messages.length" class="welcome">
					<view class="welcome-logo"><mr-icon name="sparkles" :size="34" color="#fff" /></view>
					<text class="welcome-title">你好，我是 MedResearch AI 科研助手</text>
					<text class="welcome-desc">我可以帮你解读论文、解释统计结果、判断研究设计与方法适用性、梳理报告结构。所有统计数字以平台真实计算结果为准，我不会编造数据。</text>
					<view class="quick-list">
						<view v-for="q in quickQuestions" :key="q" class="quick-chip" @click="send(q)">
							<mr-icon name="arrowRight" :size="14" color="#1d9c8c" />
							<text>{{ q }}</text>
						</view>
					</view>
				</view>

				<view v-for="(m, i) in messages" :key="i" class="msg-row" :class="m.role === 'user' ? 'is-user' : 'is-ai'">
					<view v-if="m.role === 'assistant'" class="msg-avatar"><mr-icon name="sparkles" :size="18" color="#fff" /></view>
					<view class="msg-bubble" :class="m.role === 'user' ? 'bubble-user' : 'bubble-ai'">
						<mr-markdown class="msg-text" :content="m.content" :theme="m.role === 'user' ? 'dark' : 'light'" />
					</view>
				</view>

				<view v-if="sending" class="msg-row is-ai">
					<view class="msg-avatar"><mr-icon name="sparkles" :size="18" color="#fff" /></view>
					<view class="msg-bubble bubble-ai typing">
						<view class="dot" /><view class="dot dot2" /><view class="dot dot3" />
					</view>
				</view>
				<view class="msg-bottom-space" />
			</scroll-view>

			<!-- 输入区 -->
			<view class="input-bar">
				<textarea
					class="input-area"
					v-model="draft"
					placeholder="输入你的科研问题，Enter 发送（Shift+Enter 换行）"
					placeholder-class="ph"
					auto-height
					:maxlength="2000"
					:show-confirm-bar="false"
					confirm-type="send"
					@confirm="send()"
				/>
				<view class="send-btn" :class="{ 'is-disabled': sending || !draft.trim() }" @click="send()">
					<mr-icon name="arrowRight" :size="22" color="#fff" />
				</view>
			</view>
		</view>

		<!-- 历史会话弹窗 -->
		<view v-if="showConv" class="mr-modal-mask" @click="showConv = false">
			<view class="mr-modal-panel conv-panel" @click.stop>
				<view class="conv-head">
					<text class="conv-title">历史会话</text>
					<view class="conv-close" @click="showConv = false"><mr-icon name="close" :size="20" color="#556763" /></view>
				</view>
				<scroll-view scroll-y class="conv-list">
					<view v-if="!conversations.length" class="conv-empty">暂无历史会话</view>
					<view v-for="c in conversations" :key="c._id" class="conv-item" @click="loadConversation(c._id)">
						<view class="conv-item-main">
							<text class="conv-item-title mr-ellipsis">{{ c.title || '未命名对话' }}</text>
							<text class="conv-item-meta">{{ formatTime(c.updated_at) }} · {{ c.model || 'AI' }}</text>
						</view>
						<view class="conv-item-del" @click.stop="removeConv(c._id)"><mr-icon name="trash" :size="16" color="#d96557" /></view>
					</view>
				</scroll-view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed, nextTick } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { aiApi } from '@/api/ai'
import { formatTime } from '@/utils/format'

const messages = ref([])
const draft = ref('')
const sending = ref(false)
const conversationId = ref('')
const currentTitle = ref('')
const scrollTop = ref(0)
const showConv = ref(false)
const conversations = ref([])
const modelStatus = ref(null)

const ctxLiteratureIds = ref([])
const ctxDatasetId = ref('')
const ctxResultId = ref('')

const quickQuestions = [
	'帮我解释一下这个统计结果的含义和临床意义',
	'这篇论文的研究设计和统计方法有哪些局限？',
	'独立样本 t 检验和 Mann-Whitney U 检验该怎么选？',
	'帮我梳理一份医学科研论文的结果部分写作框架'
]

const contextChips = computed(() => {
	const chips = []
	if (ctxLiteratureIds.value.length) chips.push({ key: 'lit', icon: 'book', label: `文献 ×${ctxLiteratureIds.value.length}` })
	if (ctxDatasetId.value) chips.push({ key: 'ds', icon: 'database', label: '数据集' })
	if (ctxResultId.value) chips.push({ key: 'res', icon: 'sigma', label: '统计结果' })
	return chips
})

function clearContext(key) {
	if (key === 'lit') ctxLiteratureIds.value = []
	if (key === 'ds') ctxDatasetId.value = ''
	if (key === 'res') ctxResultId.value = ''
}

function buildContext() {
	return {
		literatureIds: ctxLiteratureIds.value,
		datasetId: ctxDatasetId.value,
		resultId: ctxResultId.value
	}
}

async function send(preset) {
	const text = (typeof preset === 'string' ? preset : draft.value).trim()
	if (!text || sending.value) return
	if (modelStatus.value && !modelStatus.value.configured) {
		uni.showModal({ title: '未配置 AI Key', content: '请先在「我的与设置」中配置 DeepSeek API Key，或先跳过 AI 功能。', confirmText: '去配置', success: (r) => r.confirm && goSettings() })
		return
	}
	draft.value = ''
	messages.value.push({ role: 'user', content: text })
	sending.value = true
	scrollToBottom()
	try {
		const res = await aiApi.chat({
			conversationId: conversationId.value || undefined,
			message: text,
			context: buildContext()
		})
		conversationId.value = res.conversationId
		if (!currentTitle.value) currentTitle.value = text.slice(0, 24)
		messages.value.push({ role: 'assistant', content: res.reply || '（AI 未返回内容）' })
	} catch (e) {
		messages.value.push({ role: 'assistant', content: '抱歉，调用 AI 服务失败：' + (e.message || '请稍后重试或检查 Key/网络。') })
	} finally {
		sending.value = false
		scrollToBottom()
	}
}

function scrollToBottom() {
	nextTick(() => {
		scrollTop.value = scrollTop.value + 100000
	})
}

function newConversation() {
	conversationId.value = ''
	currentTitle.value = ''
	messages.value = []
}

async function openConversations() {
	showConv.value = true
	try {
		conversations.value = await aiApi.listConversations()
	} catch (e) {
		conversations.value = []
	}
}
async function loadConversation(id) {
	try {
		const conv = await aiApi.getConversation(id)
		conversationId.value = conv._id
		currentTitle.value = conv.title || ''
		messages.value = (conv.messages || []).filter((m) => m.role === 'user' || m.role === 'assistant')
		showConv.value = false
		scrollToBottom()
	} catch (e) {
		uni.showToast({ title: '加载会话失败', icon: 'none' })
	}
}
async function removeConv(id) {
	const ok = await new Promise((resolve) => uni.showModal({ title: '删除会话', content: '确定删除该对话吗？', success: (r) => resolve(r.confirm) }))
	if (!ok) return
	try {
		await aiApi.deleteConversation(id)
		conversations.value = conversations.value.filter((c) => c._id !== id)
		if (conversationId.value === id) newConversation()
	} catch (e) {}
}
function goSettings() {
	uni.navigateTo({ url: '/pages/profile/index' })
}

onLoad((options) => {
	if (options.literatureId) ctxLiteratureIds.value = [options.literatureId]
	if (options.datasetId) ctxDatasetId.value = options.datasetId
	if (options.resultId) ctxResultId.value = options.resultId
	aiApi.getModelStatus().then((s) => { modelStatus.value = s }).catch(() => {})
})
</script>

<style lang="scss" scoped>
.chat-shell {
	display: flex;
	flex-direction: column;
	height: calc(100vh - 88rpx - 104rpx - env(safe-area-inset-bottom));
	margin: -24rpx;
	background: #f5faf8;
	border-radius: 24rpx;
	overflow: hidden;
}
@media (min-width: 900px) {
	.chat-shell {
		height: calc(100vh - 88px - 56px);
		margin: -28px -40px 0;
		border-radius: 0;
	}
}
.chat-toolbar {
	display: flex;
	align-items: center;
	padding: 16rpx 24rpx;
	background: #fff;
	border-bottom: 1rpx solid #e4eeeb;
	flex-shrink: 0;
}
.tb-btn { display: flex; align-items: center; padding: 8rpx 16rpx; border-radius: 10rpx; background: #f0faf7; }
.tb-text { font-size: 23rpx; color: #147a6e; margin-left: 8rpx; }
.tb-title { flex: 1; min-width: 0; text-align: center; font-size: 25rpx; font-weight: 600; color: #1e2d2a; margin: 0 16rpx; }
.model-warn { display: flex; align-items: center; gap: 10rpx; padding: 14rpx 24rpx; background: #fdf8ee; flex-shrink: 0; }
.mw-text { flex: 1; font-size: 21rpx; color: #9a6b1c; line-height: 1.5; }
.context-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; padding: 12rpx 24rpx; background: #f0faf7; border-bottom: 1rpx solid #e0f0eb; flex-shrink: 0; }
.ctx-label { font-size: 21rpx; color: #5a706a; }
.ctx-chip { display: inline-flex; align-items: center; height: 44rpx; padding: 0 12rpx; border-radius: 999rpx; background: #fff; border: 1rpx solid #bfe3da; font-size: 20rpx; color: #147a6e; }
.ctx-chip text { margin: 0 6rpx; }
.ctx-close { display: flex; align-items: center; justify-content: center; width: 28rpx; height: 28rpx; }
.msg-scroll { flex: 1; min-height: 0; padding: 24rpx; box-sizing: border-box; }
.welcome { padding: 30rpx 10rpx; display: flex; flex-direction: column; align-items: center; }
.welcome-logo { width: 110rpx; height: 110rpx; border-radius: 30rpx; background: linear-gradient(135deg, #35c3b0, #1d9c8c); display: flex; align-items: center; justify-content: center; box-shadow: 0 12rpx 28rpx rgba(29,156,140,.3); }
.welcome-title { font-size: 32rpx; font-weight: 700; color: #1e2d2a; margin-top: 24rpx; }
.welcome-desc { font-size: 24rpx; color: #556763; line-height: 1.8; text-align: center; margin-top: 16rpx; }
.quick-list { width: 100%; margin-top: 28rpx; display: flex; flex-direction: column; gap: 14rpx; }
.quick-chip { display: flex; align-items: center; padding: 20rpx 24rpx; background: #fff; border: 1rpx solid #e0eae7; border-radius: 16rpx; font-size: 24rpx; color: #3a4d49; }
.quick-chip text { margin-left: 12rpx; line-height: 1.5; }
.msg-row { display: flex; margin-bottom: 24rpx; align-items: flex-start; }
.msg-row.is-user { justify-content: flex-end; }
.msg-avatar { width: 64rpx; height: 64rpx; border-radius: 18rpx; background: linear-gradient(135deg, #35c3b0, #1d9c8c); display: flex; align-items: center; justify-content: center; flex-shrink: 0; margin-right: 14rpx; }
.msg-bubble { max-width: 78%; padding: 20rpx 24rpx; border-radius: 20rpx; }
.bubble-ai { background: #fff; border: 1rpx solid #e4eeeb; border-top-left-radius: 6rpx; }
.bubble-user { background: #2fb8a6; border-top-right-radius: 6rpx; }
.msg-text { font-size: 26rpx; line-height: 1.8; white-space: pre-wrap; word-break: break-word; }
.bubble-ai .msg-text { color: #2c3e3a; }
.bubble-user .msg-text { color: #fff; }
.typing { display: flex; align-items: center; gap: 10rpx; padding: 26rpx 28rpx; }
.dot { width: 14rpx; height: 14rpx; border-radius: 50%; background: #9fd4c9; animation: blink 1.2s infinite both; }
.dot2 { animation-delay: .2s; }
.dot3 { animation-delay: .4s; }
@keyframes blink { 0%, 80%, 100% { opacity: .3; } 40% { opacity: 1; } }
.msg-bottom-space { height: 10rpx; }
.input-bar { display: flex; align-items: flex-end; gap: 16rpx; padding: 16rpx 24rpx; padding-bottom: calc(16rpx + env(safe-area-inset-bottom)); background: #fff; border-top: 1rpx solid #e4eeeb; flex-shrink: 0; }
.input-area { flex: 1; min-height: 72rpx; max-height: 200rpx; padding: 18rpx 24rpx; background: #f5faf8; border: 1rpx solid #dce7e3; border-radius: 20rpx; font-size: 26rpx; line-height: 1.5; box-sizing: border-box; }
.ph { color: #a7b5b1; }
.send-btn { width: 76rpx; height: 76rpx; border-radius: 50%; background: #2fb8a6; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.send-btn.is-disabled { opacity: .45; }
.conv-panel { width: 86%; max-width: 640rpx; max-height: 78vh; display: flex; flex-direction: column; padding: 0; overflow: hidden; }
.conv-head { display: flex; align-items: center; justify-content: space-between; padding: 28rpx 30rpx; border-bottom: 1rpx solid #eef3f2; }
.conv-title { font-size: 30rpx; font-weight: 700; color: #1e2d2a; }
.conv-close { width: 56rpx; height: 56rpx; display: flex; align-items: center; justify-content: center; }
.conv-list { max-height: 60vh; padding: 12rpx 20rpx 24rpx; }
.conv-empty { text-align: center; color: #8fa09c; font-size: 24rpx; padding: 60rpx 0; }
.conv-item { display: flex; align-items: center; padding: 22rpx 16rpx; border-bottom: 1rpx solid #f0f5f3; }
.conv-item-main { flex: 1; min-width: 0; }
.conv-item-title { display: block; font-size: 26rpx; color: #1e2d2a; font-weight: 500; }
.conv-item-meta { display: block; font-size: 20rpx; color: #a7b5b1; margin-top: 6rpx; }
.conv-item-del { width: 64rpx; height: 64rpx; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
</style>
