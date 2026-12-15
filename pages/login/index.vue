<template>
	<view class="login-page">
		<view class="login-bg">
			<view class="bg-circle bg-circle-1"></view>
			<view class="bg-circle bg-circle-2"></view>
		</view>

		<view class="login-wrap">
			<!-- 左侧品牌区（桌面端） -->
			<view class="login-brand">
				<view class="brand-logo">
					<mr-icon name="sparkles" :size="34" color="#ffffff" :stroke-width="2" />
				</view>
				<text class="brand-name">MedResearch AI</text>
				<text class="brand-title">医学文献与科研数据<br />智能分析平台</text>
				<view class="brand-features">
					<view v-for="f in features" :key="f" class="brand-feature">
						<view class="feature-check"><mr-icon name="check" :size="13" color="#1d9c8c" :stroke-width="2.6" /></view>
						<text>{{ f }}</text>
					</view>
				</view>
				<text class="brand-note">所有医学数据默认私有存储，AI 分析前建议完成去标识化。</text>
			</view>

			<!-- 右侧表单卡 -->
			<view class="login-card">
				<view class="login-tabs">
					<view class="login-tab" :class="{ active: mode === 'login' }" @click="mode = 'login'">登录</view>
					<view class="login-tab" :class="{ active: mode === 'register' }" @click="mode = 'register'">注册</view>
					<view class="tab-line" :style="{ transform: mode === 'login' ? 'translateX(0)' : 'translateX(100%)' }"></view>
				</view>

				<view class="form-item">
					<text class="form-label">邮箱 / 用户名</text>
					<view class="form-input-wrap">
						<mr-icon name="user" :size="18" color="#8fa09c" />
						<input
							v-model="form.username"
							class="form-input"
							placeholder="建议输入邮箱，如 name@example.com"
							placeholder-class="form-placeholder"
							:maxlength="64"
						/>
					</view>
				</view>

				<view v-if="mode === 'register'" class="form-item">
					<text class="form-label">昵称（选填）</text>
					<view class="form-input-wrap">
						<mr-icon name="bookmark" :size="18" color="#8fa09c" />
						<input v-model="form.nickname" class="form-input" placeholder="如：李同学 / 课题组" placeholder-class="form-placeholder" :maxlength="20" />
					</view>
				</view>

				<view class="form-item">
					<text class="form-label">密码</text>
					<view class="form-input-wrap">
						<mr-icon name="lock" :size="18" color="#8fa09c" />
						<input
							v-model="form.password"
							class="form-input"
							:password="!showPwd"
							placeholder="至少 8 位，建议字母数字组合"
							placeholder-class="form-placeholder"
							:maxlength="64"
						/>
						<view class="form-eye" @click="showPwd = !showPwd">
							<mr-icon :name="showPwd ? 'eye' : 'lock'" :size="18" color="#8fa09c" />
						</view>
					</view>
				</view>

				<view v-if="mode === 'register'" class="form-item">
					<text class="form-label">确认密码</text>
					<view class="form-input-wrap">
						<mr-icon name="shieldCheck" :size="18" color="#8fa09c" />
						<input v-model="form.confirm" class="form-input" :password="!showPwd" placeholder="请再次输入密码" placeholder-class="form-placeholder" :maxlength="64" />
					</view>
				</view>

				<view v-if="mode === 'login'" class="form-extra">
					<text class="form-tip">{{ isPublic ? '账号注册在云端，数据按账号隔离；每人在「我的 → API 配置」填写自己的 DeepSeek Key' : '邮箱账号保存在本机（本地账号服务），密码加盐哈希存储，无需云空间' }}</text>
				</view>

				<view class="mr-btn mr-btn-primary submit-btn" :class="{ disabled: submitting }" @click="submit">
					<view v-if="submitting" class="mr-spinner" style="width:32rpx;height:32rpx;border-width:3rpx;border-color:rgba(255,255,255,.4);border-top-color:#fff"></view>
					<text>{{ submitting ? '请稍候…' : mode === 'login' ? '登 录' : '注册并登录' }}</text>
				</view>

				<view class="demo-divider"><text class="demo-divider-line"></text><text class="demo-divider-text">没有账号？</text><text class="demo-divider-line"></text></view>

				<view class="demo-btn" :class="{ disabled: demoLoading }" @click="enterDemo">
					<mr-icon name="sparkles" :size="17" color="#1d9c8c" :stroke-width="2" />
					<text>{{ demoLoading ? '正在进入…' : '免登录本地演示（无需云空间）' }}</text>
				</view>
				<text class="demo-note">{{ isPublic ? '注册后即可使用文献库、论文解析、AI 分析与科研前沿等全部功能；账号与数据在云端按人隔离，刷新不丢失。也可先点上方按钮浏览界面（演示模式不能保存数据）。' : '不想注册可点上方按钮一键体验演示；注册邮箱账号后数据保存在本机、刷新不丢失。文献库、AI 助手等云端功能需关联 uniCloud 并部署云函数。' }}</text>

				<view v-if="errorMsg" class="login-error">
					<mr-icon name="alert" :size="16" color="#d96557" />
					<text>{{ errorMsg }}</text>
				</view>

				<view class="login-foot">
					<text>首次使用？</text>
					<text class="login-foot-link" @click="mode = mode === 'login' ? 'register' : 'login'">
						{{ mode === 'login' ? '创建账号' : '返回登录' }}
					</text>
				</view>

				<view class="login-config-tip" @click="goDocs">
					<mr-icon name="info" :size="15" color="#4a90c2" />
					<text>无法登录？查看 uniCloud 服务空间与云函数部署说明</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script setup>
import { reactive, ref } from 'vue'
import { useUserStore } from '@/store/user'
import { isPublicH5 } from '@/utils/runtime-env'

const userStore = useUserStore()
// 公网托管 H5：账号走云端 user-co；本地开发仍走本机 Python 账号服务
const isPublic = isPublicH5()
const mode = ref('login')
const showPwd = ref(false)
const submitting = ref(false)
const demoLoading = ref(false)
const errorMsg = ref('')
const form = reactive({ username: '', nickname: '', password: '', confirm: '' })

const features = [
	'PDF 医学论文结构化解析与原文溯源',
	'Excel / CSV 真实统计分析与可视化',
	'论文方法与实验数据联合分析',
	'AI 科研助手与多文献横向对比'
]

function validate() {
	const username = form.username.trim(); if (!username) return '请输入邮箱或用户名'; if (username.includes('@') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(username)) return '邮箱格式不正确，请检查后重试'
	if (form.username.trim().length < 3) return '账号长度至少 3 个字符'
	if (!form.password) return '请输入密码'
	if (form.password.length < 8) return '密码长度至少 8 位'
	if (mode.value === 'register') {
		if (form.password !== form.confirm) return '两次输入的密码不一致'
	}
	return ''
}

async function submit() {
	errorMsg.value = ''
	const err = validate()
	if (err) {
		errorMsg.value = err
		return
	}
	submitting.value = true
	try {
		if (mode.value === 'login') {
			await userStore.login(form.username.trim(), form.password)
		} else {
			await userStore.register(form.username.trim(), form.password, form.nickname.trim())
		}
		uni.showToast({ title: mode.value === 'login' ? '登录成功' : '注册成功', icon: 'success' })
		setTimeout(() => {
			uni.reLaunch({ url: '/pages/index/index' })
		}, 500)
	} catch (e) {
		const msg = e?.message || ''
			if (isPublic) {
				// 公网托管：账号在云端，不依赖本机 Python 服务
				if (/failed to fetch|network|网络|load failed|abort|request:fail|CORS|跨域/i.test(msg)) {
					errorMsg.value = '无法连接云端服务，请检查网络后重试；若多次失败请联系管理员'
				} else {
					errorMsg.value = msg || '登录失败，请稍后重试'
				}
			} else if (/failed to fetch|network|网络|load failed|abort/i.test(msg)) {
				errorMsg.value = '无法连接本地账号服务，请确认 Python 统计服务已启动（可双击项目根目录的 启动MedResearch.bat）'
			} else {
				errorMsg.value = msg || '登录失败，请稍后重试'
			}
	} finally {
		submitting.value = false
	}
}

function enterDemo() {
	if (demoLoading.value) return
	errorMsg.value = ''
	demoLoading.value = true
	try {
		userStore.loginDemo()
		uni.showToast({ title: '已进入本地演示模式', icon: 'none', duration: 1600 })
		setTimeout(() => {
			uni.reLaunch({ url: '/pages/index/index' })
		}, 450)
	} catch (e) {
		errorMsg.value = e?.message || '演示模式启动失败，请重试'
		demoLoading.value = false
	}
}

function goDocs() {
	uni.showModal({
		title: '部署说明',
		content: '请打开项目根目录 docs/部署说明.md，按步骤关联 uniCloud 阿里云服务空间、上传云函数与数据库 Schema。',
		showCancel: false,
		confirmText: '我知道了'
	})
}
</script>

<style lang="scss" scoped>
.login-page {
	min-height: 100vh;
	background: #f5faf8;
	position: relative;
	overflow: hidden;
}
.login-bg {
	position: absolute;
	inset: 0;
	pointer-events: none;
}
.bg-circle {
	position: absolute;
	border-radius: 50%;
	filter: blur(2px);
}
.bg-circle-1 {
	width: 600rpx;
	height: 600rpx;
	right: -200rpx;
	top: -180rpx;
	background: radial-gradient(circle, rgba(47, 184, 166, 0.16), rgba(47, 184, 166, 0));
}
.bg-circle-2 {
	width: 500rpx;
	height: 500rpx;
	left: -180rpx;
	bottom: -160rpx;
	background: radial-gradient(circle, rgba(111, 168, 201, 0.14), rgba(111, 168, 201, 0));
}
.login-wrap {
	position: relative;
	z-index: 2;
	min-height: 100vh;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 80rpx;
	padding: 60rpx 40rpx;
}
.login-brand {
	display: none;
	width: 520rpx;
}
@media (min-width: 900px) {
	.login-brand {
		display: block;
	}
}
.brand-logo {
	width: 96rpx;
	height: 96rpx;
	border-radius: 26rpx;
	background: linear-gradient(135deg, #35c3b0, #1d9c8c);
	display: flex;
	align-items: center;
	justify-content: center;
	box-shadow: 0 16rpx 40rpx rgba(29, 156, 140, 0.3);
}
.brand-name {
	display: block;
	font-size: 44rpx;
	font-weight: 700;
	color: #1e2d2a;
	margin-top: 28rpx;
}
.brand-title {
	display: block;
	font-size: 34rpx;
	font-weight: 600;
	color: #1d9c8c;
	line-height: 1.5;
	margin-top: 16rpx;
}
.brand-features {
	margin-top: 44rpx;
	display: flex;
	flex-direction: column;
	gap: 22rpx;
}
.brand-feature {
	display: flex;
	align-items: center;
	font-size: 26rpx;
	color: #556763;
}
.feature-check {
	width: 36rpx;
	height: 36rpx;
	border-radius: 50%;
	background: #e3f5f1;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-right: 16rpx;
	flex-shrink: 0;
}
.brand-note {
	display: block;
	margin-top: 44rpx;
	font-size: 22rpx;
	color: #8fa09c;
	line-height: 1.7;
}

.login-card {
	width: 100%;
	max-width: 640rpx;
	background: #fff;
	border-radius: 28rpx;
	padding: 48rpx 44rpx;
	box-shadow: 0 20rpx 60rpx rgba(30, 45, 42, 0.1);
	border: 1rpx solid #e4eeeb;
}
.login-tabs {
	position: relative;
	display: flex;
	margin-bottom: 40rpx;
	border-bottom: 2rpx solid #eef3f2;
}
.login-tab {
	flex: 1;
	text-align: center;
	height: 80rpx;
	line-height: 80rpx;
	font-size: 30rpx;
	color: #8fa09c;
	font-weight: 500;
	transition: color 0.2s;
}
.login-tab.active {
	color: #1d9c8c;
	font-weight: 700;
}
.tab-line {
	position: absolute;
	bottom: -2rpx;
	left: 0;
	width: 50%;
	height: 4rpx;
	background: #2fb8a6;
	border-radius: 2rpx;
	transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.form-item {
	margin-bottom: 28rpx;
}
.form-label {
	display: block;
	font-size: 24rpx;
	color: #556763;
	font-weight: 500;
	margin-bottom: 14rpx;
}
.form-input-wrap {
	display: flex;
	align-items: center;
	height: 92rpx;
	padding: 0 24rpx;
	background: #f8fbfa;
	border: 2rpx solid #e4eeeb;
	border-radius: 16rpx;
	transition: border-color 0.2s;
}
.form-input-wrap:focus-within {
	border-color: #2fb8a6;
	background: #fff;
}
.form-input {
	flex: 1;
	height: 100%;
	margin-left: 16rpx;
	font-size: 28rpx;
	color: #1e2d2a;
}
.form-placeholder {
	color: #b3c0bc;
	font-size: 26rpx;
}
.form-eye {
	padding: 8rpx;
}
.form-extra {
	margin: -8rpx 0 24rpx;
}
.form-tip {
	font-size: 21rpx;
	color: #8fa09c;
}
.submit-btn {
	width: 100%;
	height: 92rpx;
	font-size: 30rpx;
	margin-top: 8rpx;
}
.submit-btn text {
	margin-left: 12rpx;
}
.submit-btn.disabled {
	opacity: 0.7;
}

.demo-divider {
	display: flex;
	align-items: center;
	gap: 16rpx;
	margin: 30rpx 0 22rpx;
}
.demo-divider-line {
	flex: 1;
	height: 2rpx;
	background: #e4eeeb;
}
.demo-divider-text {
	font-size: 21rpx;
	color: #a7b5b1;
}
.demo-btn {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12rpx;
	height: 88rpx;
	border-radius: 16rpx;
	border: 2rpx solid #9fd9cf;
	background: #f0faf7;
	color: #147a6e;
	font-size: 27rpx;
	font-weight: 600;
	transition: background 0.2s;
}
.demo-btn:active {
	background: #e1f4ef;
}
.demo-btn.disabled {
	opacity: 0.7;
}
.demo-note {
	display: block;
	margin-top: 16rpx;
	font-size: 20rpx;
	line-height: 1.6;
	color: #93a39e;
	text-align: center;
}

.login-error {
	display: flex;
	align-items: center;
	gap: 10rpx;
	margin-top: 20rpx;
	padding: 18rpx 20rpx;
	background: #fbeae7;
	border-radius: 12rpx;
	font-size: 23rpx;
	color: #d96557;
	line-height: 1.5;
}
.login-error text {
	flex: 1;
}
.login-foot {
	display: flex;
	justify-content: center;
	gap: 8rpx;
	margin-top: 28rpx;
	font-size: 25rpx;
	color: #8fa09c;
}
.login-foot-link {
	color: #1d9c8c;
	font-weight: 600;
}
.login-config-tip {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	margin-top: 24rpx;
	font-size: 21rpx;
	color: #4a90c2;
}
.login-config-tip text {
	margin-left: 4rpx;
}
</style>
