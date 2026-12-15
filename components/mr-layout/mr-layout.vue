<template>
	<view class="mr-layout">
		<!-- ============ 桌面端侧边导航 ============ -->
		<view class="mr-sidebar">
			<view class="mr-brand" @click="go('/pages/index/index')">
				<view class="mr-brand-logo">
					<mr-icon name="sparkles" :size="22" color="#ffffff" :stroke-width="2" />
				</view>
				<view class="mr-brand-text">
					<text class="mr-brand-name">MedResearch AI</text>
					<text class="mr-brand-sub">医学科研智能分析平台</text>
				</view>
			</view>

			<scroll-view scroll-y class="mr-nav-scroll">
				<view v-for="group in navGroups" :key="group.title" class="mr-nav-group">
					<text class="mr-nav-group-title">{{ group.title }}</text>
					<view
						v-for="item in group.items"
						:key="item.path"
						class="mr-nav-item"
						:class="{ 'is-active': activePath === item.path }"
						@click="go(item.path)"
					>
						<mr-icon :name="item.icon" :size="19" :color="activePath === item.path ? '#1d9c8c' : '#7a8b87'" />
						<text class="mr-nav-label">{{ item.label }}</text>
						<view v-if="item.badge && runningCount > 0" class="mr-nav-badge">{{ runningCount }}</view>
					</view>
				</view>
			</scroll-view>

			<view class="mr-sidebar-footer">
				<view v-if="userStore.isLogin" class="mr-user-card" @click="go('/pages/profile/index')">
					<view class="mr-avatar">{{ avatarText }}</view>
					<view class="mr-user-meta">
						<text class="mr-user-name">{{ userStore.displayName }}</text>
						<text class="mr-user-status">已登录 · 本地数据私有</text>
					</view>
					<mr-icon name="chevronRight" :size="16" color="#8fa09c" />
				</view>
				<view v-else class="mr-login-card" @click="go('/pages/login/index')">
					<mr-icon name="user" :size="18" color="#1d9c8c" />
					<text class="mr-login-text">登录 / 注册</text>
				</view>
			</view>
		</view>

		<!-- ============ 移动端抽屉导航 ============ -->
		<view v-if="appStore.drawerOpen" class="mr-drawer-mask" @click="appStore.toggleDrawer(false)">
			<view class="mr-drawer" @click.stop>
				<view class="mr-drawer-head">
					<view class="mr-brand">
						<view class="mr-brand-logo">
							<mr-icon name="sparkles" :size="20" color="#ffffff" :stroke-width="2" />
						</view>
						<text class="mr-brand-name">MedResearch AI</text>
					</view>
					<view class="mr-drawer-close" @click="appStore.toggleDrawer(false)">
						<mr-icon name="close" :size="20" color="#556763" />
					</view>
				</view>
				<scroll-view scroll-y class="mr-nav-scroll">
					<view v-for="group in navGroups" :key="group.title" class="mr-nav-group">
						<text class="mr-nav-group-title">{{ group.title }}</text>
						<view
							v-for="item in group.items"
							:key="item.path"
							class="mr-nav-item"
							:class="{ 'is-active': activePath === item.path }"
							@click="go(item.path)"
						>
							<mr-icon :name="item.icon" :size="19" :color="activePath === item.path ? '#1d9c8c' : '#7a8b87'" />
							<text class="mr-nav-label">{{ item.label }}</text>
						</view>
					</view>
				</scroll-view>
				<view class="mr-drawer-foot">
					<view v-if="userStore.isLogin" class="mr-user-card" @click="go('/pages/profile/index')">
						<view class="mr-avatar">{{ avatarText }}</view>
						<view class="mr-user-meta">
							<text class="mr-user-name">{{ userStore.displayName }}</text>
							<text class="mr-user-status">账号设置与隐私</text>
						</view>
					</view>
					<view v-else class="mr-login-card" @click="go('/pages/login/index')">
						<mr-icon name="user" :size="18" color="#1d9c8c" />
						<text class="mr-login-text">登录 / 注册</text>
					</view>
				</view>
			</view>
		</view>

		<!-- ============ 主内容区 ============ -->
		<view class="mr-main">
			<!-- 移动端顶栏 -->
			<view class="mr-mobile-topbar">
				<view class="mr-topbar-left" @click="appStore.toggleDrawer(true)">
					<mr-icon name="menu" :size="22" color="#1e2d2a" />
				</view>
				<text class="mr-mobile-title">{{ title }}</text>
				<view class="mr-topbar-right" @click="go('/pages/task/index')">
					<mr-icon name="bell" :size="20" color="#556763" />
					<view v-if="runningCount > 0" class="mr-topbar-dot">{{ runningCount }}</view>
				</view>
			</view>

			<!-- 桌面端顶栏 -->
			<view class="mr-desktop-topbar">
				<view class="mr-desktop-title-wrap">
					<text class="mr-desktop-title">{{ title }}</text>
					<text v-if="subtitle" class="mr-desktop-subtitle">{{ subtitle }}</text>
				</view>
				<view class="mr-desktop-actions">
					<view class="mr-top-action" @click="go('/pages/task/index')">
						<mr-icon name="task" :size="18" color="#556763" />
						<text class="mr-top-action-text">任务中心</text>
						<view v-if="runningCount > 0" class="mr-top-action-badge">{{ runningCount }}</view>
					</view>
					<view class="mr-top-action" @click="go('/pages/assistant/chat')">
						<mr-icon name="sparkles" :size="18" color="#1d9c8c" />
						<text class="mr-top-action-text" style="color:#1d9c8c">AI 助手</text>
					</view>
				</view>
			</view>

			<view class="mr-content">
				<slot />
			</view>
		</view>

		<!-- ============ 移动端底部导航 ============ -->
		<view class="mr-bottom-nav">
			<view
				v-for="item in bottomNav"
				:key="item.path"
				class="mr-bottom-item"
				:class="{ 'is-active': activePath === item.path }"
				@click="go(item.path)"
			>
				<mr-icon :name="item.icon" :size="22" :color="activePath === item.path ? '#1d9c8c' : '#9aa8a4'" />
				<text class="mr-bottom-label">{{ item.label }}</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed } from 'vue'
import { useAppStore } from '@/store/app'
import { useUserStore } from '@/store/user'
import { useTaskStore } from '@/store/task'

const props = defineProps({
	title: { type: String, default: 'MedResearch AI' },
	subtitle: { type: String, default: '' }
})

const appStore = useAppStore()
const userStore = useUserStore()
const taskStore = useTaskStore()

const runningCount = computed(() => taskStore.runningCount)
const avatarText = computed(() => (userStore.displayName || 'U').slice(0, 1).toUpperCase())

const navGroups = [
	{
		title: '概览',
		items: [{ label: '科研工作台', path: '/pages/index/index', icon: 'home' }]
	},
	{
		title: '文献研究',
		items: [
			{ label: '文献库', path: '/pages/literature/list', icon: 'book' },
			{ label: '科研前沿', path: '/pages/feed/index', icon: 'activity' },
			{ label: '上传论文', path: '/pages/literature/upload', icon: 'upload' },
			{ label: '文献知识库', path: '/pages/knowledge/index', icon: 'library' },
			{ label: '多文献对比', path: '/pages/knowledge/compare', icon: 'layers' }
		]
	},
	{
		title: '数据分析',
		items: [
			{ label: '数据项目', path: '/pages/analysis/list', icon: 'database' },
			{ label: '上传科研数据', path: '/pages/analysis/upload', icon: 'upload' },
			{ label: '文献数据联合分析', path: '/pages/joint/index', icon: 'merge' }
		]
	},
	{
		title: '智能与报告',
		items: [
			{ label: 'AI 科研助手', path: '/pages/assistant/chat', icon: 'chat' },
			{ label: '科研报告', path: '/pages/report/index', icon: 'report' },
			{ label: '任务中心', path: '/pages/task/index', icon: 'task', badge: true }
		]
	},
	{
		title: '系统',
		items: [{ label: '我的与设置', path: '/pages/profile/index', icon: 'settings' }]
	}
]

const bottomNav = [
	{ label: '工作台', path: '/pages/index/index', icon: 'home' },
	{ label: '文献', path: '/pages/literature/list', icon: 'book' },
	{ label: '数据', path: '/pages/analysis/list', icon: 'database' },
	{ label: '助手', path: '/pages/assistant/chat', icon: 'chat' },
	{ label: '我的', path: '/pages/profile/index', icon: 'user' }
]

const MAIN_PATHS = [
	'/pages/index/index',
	'/pages/literature/list',
	'/pages/analysis/list',
	'/pages/assistant/chat',
	'/pages/profile/index'
]

const activePath = computed(() => {
	const pages = getCurrentPages()
	if (!pages.length) return ''
	return '/' + pages[pages.length - 1].route
})

function go(path) {
	appStore.toggleDrawer(false)
	if (activePath.value === path) return
	if (MAIN_PATHS.includes(path)) {
		uni.reLaunch({ url: path })
	} else {
		uni.navigateTo({ url: path })
	}
}
</script>

<style lang="scss" scoped>
.mr-layout {
	min-height: 100vh;
}

/* ===== 桌面侧边栏 ===== */
.mr-sidebar {
	display: none;
}
@media (min-width: 900px) {
	.mr-sidebar {
		display: flex;
		flex-direction: column;
		position: fixed;
		left: 0;
		top: 0;
		bottom: 0;
		width: 248px;
		background: #ffffff;
		border-right: 1rpx solid #e4eeeb;
		z-index: 100;
	}
}

.mr-brand {
	display: flex;
	align-items: center;
	padding: 32rpx 28rpx 24rpx;
}
.mr-brand-logo {
	width: 64rpx;
	height: 64rpx;
	border-radius: 18rpx;
	background: linear-gradient(135deg, #35c3b0, #1d9c8c);
	display: flex;
	align-items: center;
	justify-content: center;
	margin-right: 16rpx;
	box-shadow: 0 8rpx 20rpx rgba(29, 156, 140, 0.28);
}
.mr-brand-text {
	display: flex;
	flex-direction: column;
}
.mr-brand-name {
	font-size: 30rpx;
	font-weight: 700;
	color: #1e2d2a;
	letter-spacing: 0.5rpx;
}
.mr-brand-sub {
	font-size: 20rpx;
	color: #8fa09c;
	margin-top: 2rpx;
}

.mr-nav-scroll {
	flex: 1;
	overflow-y: auto;
	padding: 8rpx 16rpx;
}
.mr-nav-group {
	margin-bottom: 20rpx;
}
.mr-nav-group-title {
	display: block;
	font-size: 20rpx;
	color: #a7b5b1;
	padding: 16rpx 16rpx 8rpx;
	letter-spacing: 2rpx;
}
.mr-nav-item {
	display: flex;
	align-items: center;
	height: 76rpx;
	padding: 0 18rpx;
	border-radius: 14rpx;
	margin-bottom: 4rpx;
	transition: background 0.2s ease;
	position: relative;
}
.mr-nav-item:active {
	background: #f1faf8;
}
.mr-nav-item.is-active {
	background: #e3f5f1;
}
.mr-nav-item.is-active::before {
	content: '';
	position: absolute;
	left: 0;
	top: 18rpx;
	bottom: 18rpx;
	width: 6rpx;
	border-radius: 3rpx;
	background: #2fb8a6;
}
.mr-nav-label {
	font-size: 27rpx;
	color: #556763;
	margin-left: 16rpx;
	flex: 1;
}
.mr-nav-item.is-active .mr-nav-label {
	color: #147a6e;
	font-weight: 600;
}
.mr-nav-badge {
	min-width: 32rpx;
	height: 32rpx;
	padding: 0 8rpx;
	border-radius: 16rpx;
	background: #d96557;
	color: #fff;
	font-size: 20rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}

.mr-sidebar-footer {
	padding: 16rpx 20rpx 28rpx;
	border-top: 1rpx solid #eef3f2;
}
.mr-user-card,
.mr-login-card {
	display: flex;
	align-items: center;
	padding: 16rpx;
	border-radius: 16rpx;
	background: #f5faf8;
}
.mr-login-card {
	justify-content: center;
	background: #e3f5f1;
}
.mr-login-text {
	color: #1d9c8c;
	font-size: 26rpx;
	font-weight: 600;
	margin-left: 12rpx;
}
.mr-avatar {
	width: 64rpx;
	height: 64rpx;
	border-radius: 50%;
	background: #2fb8a6;
	color: #fff;
	font-size: 28rpx;
	font-weight: 600;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-right: 14rpx;
}
.mr-user-meta {
	flex: 1;
	display: flex;
	flex-direction: column;
	min-width: 0;
}
.mr-user-name {
	font-size: 26rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.mr-user-status {
	font-size: 20rpx;
	color: #8fa09c;
	margin-top: 2rpx;
}

/* ===== 移动端抽屉 ===== */
.mr-drawer-mask {
	position: fixed;
	inset: 0;
	background: rgba(30, 45, 42, 0.45);
	z-index: 200;
	animation: mr-fade-in 0.2s ease;
}
.mr-drawer {
	position: absolute;
	left: 0;
	top: 0;
	bottom: 0;
	width: 600rpx;
	max-width: 82vw;
	background: #fff;
	display: flex;
	flex-direction: column;
	animation: mr-slide-in 0.26s cubic-bezier(0.22, 0.61, 0.36, 1);
}
@keyframes mr-slide-in {
	from {
		transform: translateX(-100%);
	}
	to {
		transform: translateX(0);
	}
}
.mr-drawer-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: calc(var(--status-bar-height, 0px) + 24rpx) 24rpx 16rpx;
	border-bottom: 1rpx solid #eef3f2;
}
.mr-drawer-close {
	width: 64rpx;
	height: 64rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.mr-drawer-foot {
	padding: 16rpx 20rpx calc(env(safe-area-inset-bottom) + 20rpx);
	border-top: 1rpx solid #eef3f2;
}

/* ===== 主区域 ===== */
.mr-main {
	min-height: 100vh;
}
@media (min-width: 900px) {
	.mr-main {
		margin-left: 248px;
	}
}

.mr-mobile-topbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	height: 88rpx;
	padding: 0 24rpx;
	padding-top: var(--status-bar-height, 0px);
	background: #ffffff;
	border-bottom: 1rpx solid #e4eeeb;
	position: sticky;
	top: 0;
	z-index: 50;
}
.mr-topbar-left,
.mr-topbar-right {
	width: 64rpx;
	height: 64rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	position: relative;
}
.mr-mobile-title {
	font-size: 32rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.mr-topbar-dot {
	position: absolute;
	top: 2rpx;
	right: 0;
	min-width: 28rpx;
	height: 28rpx;
	padding: 0 6rpx;
	border-radius: 14rpx;
	background: #d96557;
	color: #fff;
	font-size: 18rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}

.mr-desktop-topbar {
	display: none;
}
@media (min-width: 900px) {
	.mr-desktop-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 88px;
		padding: 0 40px;
		background: rgba(245, 250, 248, 0.9);
		backdrop-filter: blur(12px);
		position: sticky;
		top: 0;
		z-index: 40;
		border-bottom: 1rpx solid rgba(228, 238, 235, 0.7);
	}
}
.mr-desktop-title-wrap {
	display: flex;
	align-items: baseline;
}
.mr-desktop-title {
	font-size: 22px;
	font-weight: 700;
	color: #1e2d2a;
}
.mr-desktop-subtitle {
	font-size: 13px;
	color: #8fa09c;
	margin-left: 14px;
}
.mr-desktop-actions {
	display: flex;
	align-items: center;
	gap: 12px;
}
.mr-top-action {
	display: flex;
	align-items: center;
	height: 38px;
	padding: 0 16px;
	border-radius: 10px;
	background: #fff;
	border: 1rpx solid #e4eeeb;
	position: relative;
	cursor: pointer;
	transition: all 0.2s ease;
}
.mr-top-action:hover {
	border-color: #b9ddd5;
	box-shadow: 0 4px 14px rgba(29, 156, 140, 0.1);
}
.mr-top-action-text {
	font-size: 13px;
	color: #556763;
	margin-left: 8px;
}
.mr-top-action-badge {
	min-width: 18px;
	height: 18px;
	padding: 0 5px;
	margin-left: 8px;
	border-radius: 9px;
	background: #d96557;
	color: #fff;
	font-size: 11px;
	display: flex;
	align-items: center;
	justify-content: center;
}

.mr-content {
	padding: 24rpx;
	padding-bottom: calc(140rpx + env(safe-area-inset-bottom));
}
@media (min-width: 900px) {
	.mr-content {
		padding: 28px 40px 48px;
		max-width: 1320px;
		margin: 0 auto;
	}
}

/* ===== 移动端底部导航 ===== */
.mr-bottom-nav {
	display: flex;
	position: fixed;
	left: 0;
	right: 0;
	bottom: 0;
	height: calc(104rpx + env(safe-area-inset-bottom));
	padding-bottom: env(safe-area-inset-bottom);
	background: #ffffff;
	border-top: 1rpx solid #e4eeeb;
	z-index: 100;
}
@media (min-width: 900px) {
	.mr-bottom-nav {
		display: none;
	}
}
.mr-bottom-item {
	flex: 1;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 4rpx;
}
.mr-bottom-label {
	font-size: 20rpx;
	color: #9aa8a4;
}
.mr-bottom-item.is-active .mr-bottom-label {
	color: #1d9c8c;
	font-weight: 600;
}
</style>
