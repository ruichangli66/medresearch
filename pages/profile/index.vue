<template>
	<mr-layout title="我的与设置" subtitle="账号 · 服务状态 · 隐私安全">
		<!-- 用户信息 -->
		<view class="mr-card profile-card">
			<view class="profile-main">
				<view class="profile-avatar">{{ avatarText }}</view>
				<view class="profile-info">
					<text class="profile-name">{{ userStore.displayName }}</text>
					<text class="profile-account">账号：{{ userStore.userInfo?.username || '—' }}</text>
					<view v-if="userStore.authModeText" class="profile-auth-tag" :class="'tag-' + userStore.authProvider">
						<mr-icon name="shieldCheck" :size="12" color="currentColor" />
						<text>{{ userStore.authModeText }}</text>
					</view>
					<text class="profile-meta">
						<mr-icon name="clock" :size="13" color="#8fa09c" />
						<text>注册于 {{ formatDate(userStore.userInfo?.created_at, false) }}</text>
					</text>
				</view>
				<view v-if="!userStore.isLogin" class="mr-btn mr-btn-primary" @click="goLogin">登录 / 注册</view>
			</view>
		</view>

		<!-- 服务状态 -->
		<view class="mr-card">
			<view class="mr-section-title">服务状态</view>
			<view class="status-list">
				<view class="status-row">
					<view class="status-left">
						<view class="status-icon" style="background:#e3f5f1">
							<mr-icon name="server" :size="20" color="#1d9c8c" />
						</view>
						<view>
							<text class="status-name">uniCloud 云服务空间</text>
							<text class="status-desc">{{ cloudStatus.detail || '云函数 · 云数据库 · 云存储 · 身份认证' }}</text>
						</view>
					</view>
					<view class="status-badge" :class="cloudStatus.cls">{{ cloudStatus.text }}</view>
				</view>

				<view class="status-row">
					<view class="status-left">
						<view class="status-icon" style="background:#e9f2f9">
							<mr-icon name="sparkles" :size="20" color="#4a90c2" />
						</view>
						<view>
							<text class="status-name">DeepSeek AI 服务（我的 Key）</text>
							<text class="status-desc">{{ aiStatus.configured ? '已使用我自己的 Key · 模型：' + (aiStatus.model || 'deepseek-chat') : '每人需配置自己的 Key，AI 调用消耗本人额度' }}</text>
						</view>
					</view>
					<view class="status-badge" :class="aiStatus.cls">{{ aiStatus.text }}</view>
				</view>

				<view class="status-row">
					<view class="status-left">
						<view class="status-icon" style="background:#fbf2e1">
							<mr-icon name="flask" :size="20" color="#d9932b" />
						</view>
						<view>
							<text class="status-name">Python 统计分析服务</text>
							<text class="status-desc">{{ pyStatus.url || 'Pandas / SciPy / Statsmodels / Lifelines' }}</text>
						</view>
					</view>
					<view class="status-badge" :class="pyStatus.cls">{{ pyStatus.text }}</view>
				</view>
			</view>

			<view class="status-actions">
				<view class="mr-btn mr-btn-ghost" @click="checkAll">
					<mr-icon name="refresh" :size="15" color="#1d9c8c" />
					<text>重新检测</text>
				</view>
				<view class="mr-btn mr-btn-outline" @click="showAiConfig = true">
					<mr-icon name="key" :size="15" color="#556763" />
					<text>配置 AI Key</text>
				</view>
				<view class="mr-btn mr-btn-outline" @click="showPyConfig = true">
					<mr-icon name="settings" :size="15" color="#556763" />
					<text>统计服务设置</text>
				</view>
			</view>
		</view>

		<!-- 隐私与数据安全 -->
		<view class="mr-card">
			<view class="mr-section-title">隐私与数据安全</view>
			<view class="privacy-notice">
				<mr-icon name="shieldCheck" :size="20" color="#3fa97a" />
				<view class="privacy-text">
					<text class="privacy-title">上传医学数据前请先去标识化</text>
					<text class="privacy-desc">建议移除姓名、住院号、手机号、身份证号、详细住址等直接标识符；平台不会将你的原始文件用于任何模型训练。AI 分析仅在你主动发起时将必要文本发送至 DeepSeek。</text>
				</view>
			</view>
			<view class="privacy-list">
				<view class="privacy-item">
					<mr-icon name="lock" :size="17" color="#1d9c8c" />
					<text>文件默认私有存储，仅本人可访问，服务端按身份鉴权</text>
				</view>
				<view class="privacy-item">
					<mr-icon name="checkCircle" :size="17" color="#1d9c8c" />
					<text>原始数据与清洗后数据分开保存，所有清洗操作保留可追溯日志</text>
				</view>
				<view class="privacy-item">
					<mr-icon name="eye" :size="17" color="#1d9c8c" />
					<text>AI 输出严格区分：论文原文事实 / 真实统计结果 / AI 建议 / 未验证推测</text>
				</view>
				<view class="privacy-item">
					<mr-icon name="trash" :size="17" color="#d96557" />
					<text>支持删除文献、数据集、报告及全部账号数据（不可恢复）</text>
				</view>
			</view>
			<view class="danger-zone">
				<view class="mr-btn mr-btn-outline danger-btn" @click="confirmDeleteAll">
					<mr-icon name="trash" :size="15" color="#d96557" />
					<text>删除我的全部数据</text>
				</view>
			</view>
		</view>

		<!-- 关于 -->
		<view class="mr-card">
			<view class="mr-section-title">关于平台</view>
			<view class="about-row"><text class="about-label">版本</text><text class="about-value">v0.1.0（第一阶段：架构与基础闭环）</text></view>
			<view class="about-row"><text class="about-label">技术栈</text><text class="about-value">uni-app Vue3 · uniCloud 支付宝云 · DeepSeek · Python(FastAPI)</text></view>
			<view class="about-row"><text class="about-label">部署文档</text><text class="about-value link" @click="showDocs">docs/部署说明.md</text></view>
			<view class="about-row"><text class="about-label">API 配置</text><text class="about-value link" @click="showDocs">docs/API配置说明.md</text></view>
			<view v-if="userStore.isLogin" class="logout-wrap">
				<view class="mr-btn mr-btn-outline logout-btn" @click="userStore.logout()">
					<mr-icon name="logout" :size="16" color="#d96557" />
					<text>退出登录</text>
				</view>
			</view>
		</view>

		<!-- AI Key 配置弹窗 -->
		<view v-if="showAiConfig" class="mr-modal-mask" @click="showAiConfig = false">
			<view class="mr-modal-panel" @click.stop>
				<view class="modal-title">我的 DeepSeek API Key</view>
				<view class="modal-body">
					<view class="modal-step">
						<text class="step-num">1</text>
						<text>前往 platform.deepseek.com 注册并创建 API Key（新用户有体验额度，后续按 token 计费）。</text>
					</view>
					<view class="modal-step">
						<text class="step-num">2</text>
						<text>在下方粘贴你自己的 Key 并保存。Key 仅保存在你本人的账号下，只有云函数服务端可读，前端不会回显明文；每位用户使用各自的 Key，AI 调用消耗的是你自己的 DeepSeek 额度，互不影响。</text>
					</view>
					<view class="modal-step">
						<text class="step-num">3</text>
						<text>未配置自己的 Key 时，论文正文解析、关键词、章节、数据统计等基础功能仍可使用；AI 深度结构化、AI 解读、AI 助手与报告需要配置后才能使用。</text>
					</view>
					<input v-model="apiKeyInput" class="modal-input" password placeholder="sk-xxxxxxxxxxxxxxxx" />
					<view v-if="aiStatus.configured" class="modal-current">
						<mr-icon name="checkCircle" :size="15" color="#3fa97a" />
						<text>我当前已配置：{{ aiStatus.maskedKey || '已保存' }}（重新粘贴可覆盖）</text>
					</view>
				</view>
				<view class="modal-actions">
					<view class="mr-btn mr-btn-outline" @click="showAiConfig = false">取消</view>
					<view class="mr-btn mr-btn-primary" @click="saveApiKey">保存到我的账号</view>
				</view>
			</view>
		</view>

		<!-- Python 服务配置弹窗 -->
		<view v-if="showPyConfig" class="mr-modal-mask" @click="showPyConfig = false">
			<view class="mr-modal-panel" @click.stop>
				<view class="modal-title">Python 统计服务</view>
				<view class="modal-body">
					<text class="modal-desc">
						统计服务使用 Pandas / NumPy / SciPy / Statsmodels / Lifelines 进行真实计算。
						开发期在本机运行即可，数据不出本机，无需购买云服务器。
					</text>
					<view class="modal-cmd">
						<text class="cmd-label">启动命令（项目 python-service 目录）：</text>
						<text class="cmd-text">pip install -r requirements.txt</text>
						<text class="cmd-text">python -m uvicorn app.main:app --host 127.0.0.1 --port 8765</text>
					</view>
					<text class="modal-label">服务地址（H5 开发默认走 /pyapi 代理，无需修改）</text>
					<input v-model="pyUrlInput" class="modal-input" placeholder="http://127.0.0.1:8765" />
					<view class="modal-tip">
						<mr-icon name="info" :size="14" color="#4a90c2" />
						<text>手机/App 端需填写电脑局域网地址（如 http://192.168.1.10:8765），并确保同一网络。云端部署方案与费用见 docs/Python统计服务部署方案.md。</text>
					</view>
				</view>
				<view class="modal-actions">
					<view class="mr-btn mr-btn-outline" @click="showPyConfig = false">取消</view>
					<view class="mr-btn mr-btn-primary" @click="savePyUrl">保存并检测</view>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useUserStore } from '@/store/user'
import { useAppStore } from '@/store/app'
import aiApi from '@/api/ai'
import userApi from '@/api/user'
import pythonApi from '@/api/python'
import { formatDate } from '@/utils/format'

const userStore = useUserStore()
const appStore = useAppStore()

const cloudStatus = reactive({ text: '检测中', cls: 'badge-gray', detail: '' })
const aiStatus = reactive({ text: '检测中', cls: 'badge-gray', model: '', configured: false, maskedKey: '' })
const pyStatus = reactive({ text: '未检测', cls: 'badge-gray', url: '' })

const showAiConfig = ref(false)
const showPyConfig = ref(false)
const apiKeyInput = ref('')
const pyUrlInput = ref('')

const avatarText = computed(() => (userStore.displayName || 'U').slice(0, 1).toUpperCase())

function setBadge(obj, ok, okText, failText) {
	obj.cls = ok ? 'badge-ok' : 'badge-warn'
	obj.text = ok ? okText : failText
}

async function checkCloud() {
	cloudStatus.detail = ''
	try {
		await userApi.getConfigStatus()
		cloudStatus.cls = 'badge-ok'
		cloudStatus.text = '已连接'
		cloudStatus.detail = '云函数与云数据库可用'
	} catch (e) {
		const code = e?.code || e?.errCode
		const msg = e?.message || ''
		cloudStatus.cls = 'badge-warn'
		if (code === 'SPACE_NOT_LINKED' || /尚未关联|SPACE_NOT_LINKED|服务空间尚未关联/.test(msg)) {
			cloudStatus.text = '未关联空间'
			cloudStatus.detail = '请在 HBuilderX 右键 uniCloud-alipay → 关联云服务空间'
		} else {
			cloudStatus.text = '云函数未部署'
			cloudStatus.detail = '空间已关联，请上传 user-co 云函数与 users 数据表'
		}
	}
}

async function checkAi() {
	try {
		const s = await aiApi.getModelStatus()
		aiStatus.model = s?.model || 'deepseek-chat'
		aiStatus.configured = !!s?.configured
		aiStatus.maskedKey = s?.maskedKey || ''
		setBadge(aiStatus, !!s?.configured, s?.configured ? '已配置' : '未配置', '未配置')
	} catch (e) {
		aiStatus.cls = 'badge-warn'
		aiStatus.text = '云函数未部署'
	}
}

async function checkPy() {
	pyStatus.url = appStore.pyServiceUrl || ''
	try {
		const h = await pythonApi.health()
		appStore.setPyServiceStatus(true, h?.base_url || appStore.pyServiceUrl)
		pyStatus.cls = 'badge-ok'
		pyStatus.text = '运行中'
	} catch (e) {
		appStore.setPyServiceStatus(false)
		pyStatus.cls = 'badge-warn'
		pyStatus.text = '未启动'
	}
}

async function checkAll() {
	uni.showLoading({ title: '检测服务状态…', mask: true })
	await Promise.allSettled([checkCloud(), checkAi(), checkPy()])
	uni.hideLoading()
}

async function saveApiKey() {
	const key = apiKeyInput.value.trim()
	if (!key || !key.startsWith('sk-')) {
		uni.showToast({ title: '请输入以 sk- 开头的有效 Key', icon: 'none' })
		return
	}
	try {
		await aiApi.saveApiKey(key)
		uni.showToast({ title: '已保存到你的账号', icon: 'success' })
		showAiConfig.value = false
		apiKeyInput.value = ''
		checkAi()
	} catch (e) {
		uni.showToast({ title: e?.message || '保存失败，请确认云函数已部署', icon: 'none' })
	}
}

function savePyUrl() {
	const url = pyUrlInput.value.trim().replace(/\/$/, '')
	if (url && !/^https?:\/\/.+/.test(url)) {
		uni.showToast({ title: '地址需以 http:// 或 https:// 开头', icon: 'none' })
		return
	}
	appStore.setPyServiceStatus(null, url)
	showPyConfig.value = false
	checkPy()
}

function confirmDeleteAll() {
	uni.showModal({
		title: '删除全部数据',
		content: '将永久删除你的全部文献、数据集、分析结果、对话与报告，且不可恢复。确定继续吗？',
		confirmText: '我已确认，删除',
		confirmColor: '#d96557',
		success: async (res) => {
			if (!res.confirm) return
			try {
				const { callCo } = await import('@/utils/cloud')
				await callCo('user-co', 'deleteMyData', {}, { loading: true, loadingText: '删除中…' })
				uni.showToast({ title: '已删除全部数据', icon: 'success' })
				setTimeout(() => userStore.logout(), 800)
			} catch (e) {
				uni.showToast({ title: e?.message || '删除失败', icon: 'none' })
			}
		}
	})
}

function goLogin() {
	uni.navigateTo({ url: '/pages/login/index' })
}

function showDocs() {
	uni.showModal({
		title: '项目文档',
		content: '请在项目根目录 docs/ 文件夹查看：部署说明.md、API配置说明.md、Python统计服务部署方案.md、开发计划.md。',
		showCancel: false
	})
}

onMounted(() => {
	checkAll()
	pyUrlInput.value = appStore.pyServiceUrl || ''
})
</script>

<style lang="scss" scoped>
.profile-card {
	background: linear-gradient(135deg, #ffffff 0%, #f1faf8 100%);
}
.profile-main {
	display: flex;
	align-items: center;
	gap: 24rpx;
}
.profile-avatar {
	width: 112rpx;
	height: 112rpx;
	border-radius: 50%;
	background: linear-gradient(135deg, #35c3b0, #1d9c8c);
	color: #fff;
	font-size: 44rpx;
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	box-shadow: 0 10rpx 24rpx rgba(29, 156, 140, 0.25);
}
.profile-info {
	flex: 1;
	min-width: 0;
}
.profile-name {
	display: block;
	font-size: 36rpx;
	font-weight: 700;
	color: #1e2d2a;
}
.profile-account {
	display: block;
	font-size: 24rpx;
	color: #556763;
	margin-top: 6rpx;
}
.profile-auth-tag {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	align-self: flex-start;
	margin-top: 10rpx;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
	font-size: 20rpx;
	font-weight: 600;
	line-height: 1.5;
}
.profile-auth-tag text {
	margin-left: 2rpx;
}
.tag-local {
	background: #e3f5f1;
	color: #147a6e;
}
.tag-cloud {
	background: #e9f2f9;
	color: #2f6f9e;
}
.tag-demo {
	background: #f3f0fa;
	color: #6b5b95;
}
.profile-meta {
	display: flex;
	align-items: center;
	gap: 8rpx;
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 8rpx;
}

.status-list {
	display: flex;
	flex-direction: column;
	gap: 8rpx;
}
.status-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 22rpx 0;
	border-bottom: 1rpx solid #f1f5f4;
}
.status-row:last-child {
	border-bottom: none;
}
.status-left {
	display: flex;
	align-items: center;
	gap: 18rpx;
	flex: 1;
	min-width: 0;
}
.status-icon {
	width: 76rpx;
	height: 76rpx;
	border-radius: 18rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.status-name {
	display: block;
	font-size: 27rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.status-desc {
	display: block;
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 4rpx;
}
.status-badge {
	flex-shrink: 0;
	font-size: 21rpx;
	padding: 8rpx 18rpx;
	border-radius: 999rpx;
	font-weight: 500;
}
.badge-ok {
	background: #e6f5ee;
	color: #3fa97a;
}
.badge-warn {
	background: #fbf2e1;
	color: #d9932b;
}
.badge-gray {
	background: #eef3f2;
	color: #8fa09c;
}
.status-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 16rpx;
	margin-top: 24rpx;
}

.privacy-notice {
	display: flex;
	gap: 18rpx;
	padding: 24rpx;
	background: #f1faf8;
	border-radius: 18rpx;
	border: 1rpx solid #d8efe9;
}
.privacy-text {
	flex: 1;
}
.privacy-title {
	display: block;
	font-size: 26rpx;
	font-weight: 600;
	color: #147a6e;
}
.privacy-desc {
	display: block;
	font-size: 22rpx;
	color: #556763;
	line-height: 1.8;
	margin-top: 8rpx;
}
.privacy-list {
	margin-top: 20rpx;
	display: flex;
	flex-direction: column;
	gap: 16rpx;
}
.privacy-item {
	display: flex;
	align-items: flex-start;
	gap: 14rpx;
	font-size: 23rpx;
	color: #556763;
	line-height: 1.6;
}
.privacy-item text {
	flex: 1;
}
.danger-zone {
	margin-top: 24rpx;
	padding-top: 24rpx;
	border-top: 1rpx dashed #f0d4cf;
}
.danger-btn {
	color: #d96557;
	border-color: #f0d4cf;
}

.about-row {
	display: flex;
	justify-content: space-between;
	gap: 24rpx;
	padding: 16rpx 0;
	font-size: 24rpx;
}
.about-label {
	color: #8fa09c;
	flex-shrink: 0;
}
.about-value {
	color: #556763;
	text-align: right;
}
.about-value.link {
	color: #1d9c8c;
}
.logout-wrap {
	margin-top: 24rpx;
	display: flex;
	justify-content: center;
}
.logout-btn {
	color: #d96557;
	border-color: #f0d4cf;
}

.modal-title {
	font-size: 32rpx;
	font-weight: 700;
	color: #1e2d2a;
	margin-bottom: 20rpx;
}
.modal-body {
	max-height: 60vh;
	overflow-y: auto;
}
.modal-step {
	display: flex;
	gap: 14rpx;
	font-size: 23rpx;
	color: #556763;
	line-height: 1.7;
	margin-bottom: 16rpx;
}
.step-num {
	width: 36rpx;
	height: 36rpx;
	border-radius: 50%;
	background: #e3f5f1;
	color: #1d9c8c;
	font-size: 22rpx;
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	margin-top: 4rpx;
}
.modal-step code {
	background: #eef3f2;
	padding: 2rpx 8rpx;
	border-radius: 6rpx;
	font-size: 21rpx;
}
.modal-input {
	width: 100%;
	height: 88rpx;
	padding: 0 24rpx;
	background: #f8fbfa;
	border: 2rpx solid #e4eeeb;
	border-radius: 14rpx;
	font-size: 26rpx;
	margin-top: 12rpx;
}
.modal-current {
	display: flex;
	align-items: center;
	gap: 10rpx;
	margin-top: 16rpx;
	font-size: 22rpx;
	color: #3fa97a;
}
.modal-desc {
	display: block;
	font-size: 23rpx;
	color: #556763;
	line-height: 1.8;
}
.modal-cmd {
	margin: 20rpx 0;
	padding: 20rpx;
	background: #1e2d2a;
	border-radius: 14rpx;
	display: flex;
	flex-direction: column;
	gap: 10rpx;
}
.cmd-label {
	font-size: 20rpx;
	color: #9fc4bc;
}
.cmd-text {
	font-size: 22rpx;
	color: #a7f0e2;
	font-family: monospace;
}
.modal-label {
	display: block;
	font-size: 23rpx;
	color: #556763;
	margin-top: 16rpx;
}
.modal-tip {
	display: flex;
	gap: 10rpx;
	margin-top: 16rpx;
	font-size: 21rpx;
	color: #4a90c2;
	line-height: 1.7;
}
.modal-tip text {
	flex: 1;
}
.modal-actions {
	display: flex;
	gap: 16rpx;
	margin-top: 28rpx;
}
.modal-actions .mr-btn {
	flex: 1;
}
</style>
