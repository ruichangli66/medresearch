<template>
	<mr-layout title="科研工作台" subtitle="文献解析 · 数据统计 · AI 辅助 · 联合分析">
		<!-- 欢迎区 -->
		<view class="hero">
			<view class="hero-text">
				<text class="hero-greeting">{{ greeting }}，{{ userStore.displayName }}</text>
				<text class="hero-date">{{ todayText }}</text>
				<text class="hero-desc">从上传论文到生成科研报告，一站式完成医学科研辅助工作流。</text>
				<view class="hero-actions">
					<view class="mr-btn mr-btn-primary hero-btn" @click="go('/pages/literature/upload')">
						<mr-icon name="upload" :size="17" color="#ffffff" />
						<text>上传论文</text>
					</view>
					<view class="mr-btn mr-btn-ghost hero-btn" @click="go('/pages/analysis/upload')">
						<mr-icon name="database" :size="17" color="#1d9c8c" />
						<text>新建数据分析</text>
					</view>
					<view class="mr-btn mr-btn-outline hero-btn" @click="go('/pages/assistant/chat')">
						<mr-icon name="sparkles" :size="17" color="#1d9c8c" />
						<text>AI 科研助手</text>
					</view>
				</view>
			</view>
			<view class="hero-illu">
				<view class="hero-orbit hero-orbit-1"></view>
				<view class="hero-orbit hero-orbit-2"></view>
				<view class="hero-badge">
					<mr-icon name="flask" :size="40" color="#1d9c8c" :stroke-width="1.6" />
				</view>
			</view>
		</view>

		<!-- 未登录引导（云函数正常，只是当前账号未登录） -->
		<view v-if="cloudState === 'login'" class="mr-card cloud-guide">
			<view class="cloud-guide-icon">
				<mr-icon name="user" :size="26" color="#1d9c8c" />
			</view>
			<view class="cloud-guide-body">
				<text class="cloud-guide-title">请先登录后查看科研数据</text>
				<text class="cloud-guide-desc">文献库、数据分析与任务中心均按账号隔离。登录或注册后即可使用全部功能，数据保存在云端、刷新不丢失。</text>
				<view class="cloud-guide-actions">
					<view class="mr-btn mr-btn-primary" @click="go('/pages/login/index')">
						<mr-icon name="user" :size="15" color="#ffffff" />
						<text>登录 / 注册</text>
					</view>
					<view class="mr-btn mr-btn-ghost" @click="reload">
						<mr-icon name="refresh" :size="15" color="#1d9c8c" />
						<text>重新检测</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 云空间未关联 / 云函数未部署引导（不使用模拟数据） -->
		<view v-else-if="cloudState === 'unlinked' || cloudState === 'undeployed'" class="mr-card cloud-guide">
			<view class="cloud-guide-icon">
				<mr-icon name="server" :size="26" color="#d9932b" />
			</view>
			<view class="cloud-guide-body">
				<text class="cloud-guide-title">{{ cloudState === 'undeployed' ? '云函数尚未部署到服务空间' : '尚未关联 uniCloud 云服务空间' }}</text>
				<text v-if="cloudState === 'undeployed'" class="cloud-guide-desc">服务空间已关联，但云端云函数或数据表尚未上传。请在 HBuilderX 中先右键 <code>uniCloud-alipay/cloudfunctions/common/mr-common</code> 选择「上传公共模块」，再逐个右键 <code>cloudfunctions</code> 下的云函数选择「上传部署」，并上传 <code>database</code> 下的 Schema（或在云控制台创建对应数据表）。详细步骤见项目内《部署说明.md》。</text><text v-else class="cloud-guide-desc">
					文献、数据与任务需要云端数据库与云函数支持。请在 HBuilderX 中右键
					<code>uniCloud-alipay</code> 目录 →「关联云服务空间」，选择或新建支付宝云服务空间（免费版即可），
					然后上传全部云函数与数据库 Schema。详细步骤见项目内《部署说明.md》。
				</text>
				<view class="cloud-guide-actions">
					<view class="mr-btn mr-btn-ghost" @click="reload">
						<mr-icon name="refresh" :size="15" color="#1d9c8c" />
						<text>重新检测</text>
					</view>
					<view class="mr-btn mr-btn-outline" @click="go('/pages/profile/index')">
						<mr-icon name="settings" :size="15" color="#556763" />
						<text>查看配置状态</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 统计卡片：全部来自云端真实聚合 -->
		<view class="stat-grid">
			<mr-stat-card
				label="文献总数"
				:value="stats.literatureTotal"
				icon="book"
				tone="primary"
				:sub="'已解析 ' + stats.literatureParsed + ' 篇'"
				clickable
				@click="go('/pages/literature/list')"
			/>
			<mr-stat-card
				label="数据分析任务"
				:value="stats.analysisTotal"
				icon="chart"
				tone="blue"
				:sub="'进行中 ' + stats.analysisRunning + ' 个'"
				clickable
				@click="go('/pages/analysis/list')"
			/>
			<mr-stat-card
				label="已完成分析"
				:value="stats.analysisCompleted"
				icon="checkCircle"
				tone="success"
				sub="结果可追溯、可复现"
				clickable
				@click="go('/pages/task/index')"
			/>
			<mr-stat-card
				label="科研数据集"
				:value="stats.datasetTotal"
				icon="database"
				tone="warn"
				sub="原始数据私有存储"
				clickable
				@click="go('/pages/analysis/list')"
			/>
		</view>

		<!-- 快捷功能入口 -->
		<view class="mr-card">
			<view class="mr-section-title">快捷功能</view>
			<view class="quick-grid">
				<view v-for="q in quickEntries" :key="q.path" class="quick-item" @click="go(q.path)">
					<view class="quick-icon" :style="{ background: q.bg }">
						<mr-icon :name="q.icon" :size="24" :color="q.color" />
					</view>
					<text class="quick-label">{{ q.label }}</text>
					<text class="quick-desc">{{ q.desc }}</text>
				</view>
			</view>
		</view>

		<!-- 最近文献 + 最近分析 -->
		<view class="two-col">
			<view class="mr-card">
				<view class="card-head">
					<view class="mr-section-title" style="margin-bottom:0">最近上传的论文</view>
					<text class="card-more" @click="go('/pages/literature/list')">全部<mr-icon name="chevronRight" :size="14" color="#8fa09c" /></text>
				</view>
				<view v-if="loading.recent" class="skeleton-list">
					<view v-for="i in 3" :key="i" class="mr-skeleton" style="height:96rpx;margin-bottom:16rpx"></view>
				</view>
				<mr-empty
					v-else-if="!recentLiterature.length"
					icon="book"
					title="还没有上传论文"
					desc="上传 PDF 医学论文，自动提取研究方法、实验数据与统计方法，并保留原文溯源。"
					action-text="上传第一篇论文"
					@action="go('/pages/literature/upload')"
				/>
				<view v-else>
					<view v-for="item in recentLiterature" :key="item._id" class="recent-item" @click="openLiterature(item)">
						<view class="recent-icon">
							<mr-icon name="doc" :size="20" color="#1d9c8c" />
						</view>
						<view class="recent-body">
							<text class="recent-title mr-ellipsis-2">{{ item.title || item.file_name || '未命名文献' }}</text>
							<text class="recent-meta">{{ item.year || '年份未识别' }} · {{ item.journal || '期刊未识别' }} · {{ formatRelative(item.created_at) }}</text>
						</view>
						<view class="recent-status" :class="'st-' + (item.parse_status || 'pending')">
							{{ statusText(item.parse_status) }}
						</view>
					</view>
				</view>
			</view>

			<view class="mr-card">
				<view class="card-head">
					<view class="mr-section-title" style="margin-bottom:0">最近的数据分析项目</view>
					<text class="card-more" @click="go('/pages/analysis/list')">全部<mr-icon name="chevronRight" :size="14" color="#8fa09c" /></text>
				</view>
				<view v-if="loading.recent" class="skeleton-list">
					<view v-for="i in 3" :key="i" class="mr-skeleton" style="height:96rpx;margin-bottom:16rpx"></view>
				</view>
				<mr-empty
					v-else-if="!recentDatasets.length"
					icon="database"
					title="还没有科研数据"
					desc="上传 Excel / CSV 数据，自动完成质量检查、描述统计与推断检验，结果由 Python 统计引擎真实计算。"
					action-text="上传数据"
					@action="go('/pages/analysis/upload')"
				/>
				<view v-else>
					<view v-for="item in recentDatasets" :key="item._id" class="recent-item" @click="go('/pages/analysis/descriptive?id=' + item._id)">
						<view class="recent-icon recent-icon--blue">
							<mr-icon name="table" :size="20" color="#4a90c2" />
						</view>
						<view class="recent-body">
							<text class="recent-title mr-ellipsis">{{ item.name || item.file_name }}</text>
							<text class="recent-meta">{{ item.row_count || 0 }} 行 × {{ item.column_count || 0 }} 列 · {{ formatRelative(item.created_at) }}</text>
						</view>
						<mr-icon name="chevronRight" :size="16" color="#b6c4c0" />
					</view>
				</view>
			</view>
		</view>

		<!-- 最近活动 / 任务 -->
		<view class="mr-card">
			<view class="card-head">
				<view class="mr-section-title" style="margin-bottom:0">最近的科研活动</view>
				<text class="card-more" @click="go('/pages/task/index')">任务中心<mr-icon name="chevronRight" :size="14" color="#8fa09c" /></text>
			</view>
			<view v-if="loading.tasks" class="skeleton-list">
				<view v-for="i in 2" :key="i" class="mr-skeleton" style="height:80rpx;margin-bottom:16rpx"></view>
			</view>
			<mr-empty v-else-if="!recentTasks.length" icon="clock" title="暂无进行中的任务" desc="文献解析、统计分析与报告生成都会在这里显示进度，关闭页面后任务仍会继续运行。" />
			<view v-else>
				<view v-for="task in recentTasks" :key="task.task_id" class="activity-item" @click="go('/pages/task/index')">
					<view class="activity-dot" :class="'dot-' + task.status"></view>
					<view class="activity-body">
						<text class="activity-title">{{ taskTypeText(task.task_type) }} · {{ task.current_step || statusText(task.status) }}</text>
						<text class="activity-meta">{{ formatRelative(task.created_at) }}</text>
					</view>
					<text class="activity-status" :style="{ color: statusColor(task.status) }">{{ statusText(task.status) }}</text>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { useUserStore } from '@/store/user'
import { useTaskStore } from '@/store/task'
import literatureApi from '@/api/literature'
import datasetApi from '@/api/dataset'
import taskApi from '@/api/task'
import { TASK_STATUS_TEXT, TASK_STATUS_COLOR, TASK_TYPE_TEXT } from '@/utils/constants'
import { formatRelative } from '@/utils/format'

const userStore = useUserStore()
const taskStore = useTaskStore()

const cloudState = ref('checking') // checking | ok | login | unlinked | undeployed
const loading = reactive({ recent: true, tasks: true })
const stats = reactive({
	literatureTotal: 0,
	literatureParsed: 0,
	analysisTotal: 0,
	analysisRunning: 0,
	analysisCompleted: 0,
	datasetTotal: 0
})
const recentLiterature = ref([])
const recentDatasets = ref([])
const recentTasks = ref([])

const greeting = computed(() => {
	const h = new Date().getHours()
	if (h < 6) return '夜深了'
	if (h < 9) return '早上好'
	if (h < 12) return '上午好'
	if (h < 14) return '中午好'
	if (h < 18) return '下午好'
	return '晚上好'
})
const todayText = computed(() => {
	const d = new Date()
	const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()]
	return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`
})

const quickEntries = [
	{ label: '上传论文', desc: 'PDF 智能解析', icon: 'upload', path: '/pages/literature/upload', bg: '#e3f5f1', color: '#1d9c8c' },
	{ label: '新建数据分析', desc: 'Excel / CSV 统计', icon: 'database', path: '/pages/analysis/upload', bg: '#e9f2f9', color: '#4a90c2' },
	{ label: '文献对比', desc: '多论文横向比较', icon: 'layers', path: '/pages/knowledge/compare', bg: '#f1faf8', color: '#1d9c8c' },
	{ label: 'AI 科研助手', desc: '问答与方法建议', icon: 'sparkles', path: '/pages/assistant/chat', bg: '#e3f5f1', color: '#1d9c8c' },
	{ label: '文献知识库', desc: '收藏 / 标签 / 检索', icon: 'library', path: '/pages/knowledge/index', bg: '#e9f2f9', color: '#4a90c2' },
	{ label: '联合分析', desc: '论文方法 × 我的数据', icon: 'merge', path: '/pages/joint/index', bg: '#fbf2e1', color: '#d9932b' },
	{ label: '科研报告', desc: 'Word / PDF 导出', icon: 'report', path: '/pages/report/index', bg: '#e6f5ee', color: '#3fa97a' },
	{ label: '任务中心', desc: '进度 / 重试 / 日志', icon: 'task', path: '/pages/task/index', bg: '#eef3f2', color: '#556763' }
]

function go(path) {
	uni.navigateTo({ url: path, fail: () => uni.reLaunch({ url: path }) })
}

function statusText(s) {
	return TASK_STATUS_TEXT[s] || s || '未知'
}
function statusColor(s) {
	return TASK_STATUS_COLOR[s] || '#8fa09c'
}
function taskTypeText(t) {
	return TASK_TYPE_TEXT[t] || '科研任务'
}

function openLiterature(item) {
	if (item.parse_status === 'completed') {
		uni.navigateTo({ url: '/pages/literature/detail?id=' + item._id })
	} else {
		uni.navigateTo({ url: '/pages/literature/upload?literatureId=' + item._id })
	}
}

async function loadAll() {
	cloudState.value = 'checking'
	try {
		const [statRes, litRes, dsRes, taskRes] = await Promise.allSettled([
			literatureApi.getStats(),
			literatureApi.getRecent(5),
			datasetApi.list({ pageSize: 5 }),
			taskApi.listMyTasks({ pageSize: 6 })
		])

		if (statRes.status === 'fulfilled' && statRes.value) {
			Object.assign(stats, statRes.value)
			cloudState.value = 'ok'
		} else {
			const err = statRes.reason
			const msg = String(err?.message || '')
			const code = err?.code || err?.errCode
			if (code === 'SPACE_NOT_LINKED' || /尚未关联|SPACE_NOT_LINKED|服务空间尚未关联/.test(msg)) {
				cloudState.value = 'unlinked'
			} else if (code === 'NOT_LOGIN' || /请先登录|未登录|登录已过期|UNI_ID_TOKEN_INVALID|UNI_ID_CHECK_TOKEN_FAIL/.test(msg)) {
				// 云函数与数据库均正常，只是当前未登录；不应误报为“云函数未部署”
				cloudState.value = 'login'
			} else {
				// 空间已关联但云函数/数据表未部署，或其他云端调用失败，归入 undeployed
				cloudState.value = 'undeployed'
			}
		}

		if (litRes.status === 'fulfilled') {
			recentLiterature.value = litRes.value?.list || litRes.value || []
		}
		if (dsRes.status === 'fulfilled') {
			recentDatasets.value = dsRes.value?.list || dsRes.value || []
		}
		if (taskRes.status === 'fulfilled') {
			recentTasks.value = taskRes.value?.list || taskRes.value || []
		}
	} finally {
		loading.recent = false
		loading.tasks = false
	}
}

function reload() {
	loadAll()
}

onMounted(loadAll)
onShow(() => {
	// 从上传/详情页返回时刷新
	if (cloudState.value !== 'checking') loadAll()
})
</script>

<style lang="scss" scoped>
.hero {
	position: relative;
	background: #ffffff;
	border-radius: 28rpx;
	padding: 44rpx 40rpx;
	margin-bottom: 24rpx;
	border: 1rpx solid #e4eeeb;
	box-shadow: 0 4rpx 24rpx rgba(30, 45, 42, 0.05);
	overflow: hidden;
	display: flex;
	align-items: center;
}
.hero-text {
	flex: 1;
	min-width: 0;
	z-index: 2;
}
.hero-greeting {
	display: block;
	font-size: 40rpx;
	font-weight: 700;
	color: #1e2d2a;
}
.hero-date {
	display: block;
	font-size: 24rpx;
	color: #8fa09c;
	margin-top: 10rpx;
}
.hero-desc {
	display: block;
	font-size: 26rpx;
	color: #556763;
	margin-top: 16rpx;
	line-height: 1.7;
	max-width: 620rpx;
}
.hero-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 16rpx;
	margin-top: 28rpx;
}
.hero-btn {
	height: 72rpx;
	font-size: 25rpx;
}
.hero-btn text {
	margin-left: 8rpx;
}
.hero-illu {
	position: relative;
	width: 200rpx;
	height: 200rpx;
	flex-shrink: 0;
	display: none;
}
@media (min-width: 900px) {
	.hero-illu {
		display: block;
	}
}
.hero-orbit {
	position: absolute;
	border-radius: 50%;
	border: 2rpx dashed #b9ddd5;
}
.hero-orbit-1 {
	inset: 0;
	animation: mr-spin 24s linear infinite;
}
.hero-orbit-2 {
	inset: 28rpx;
	border-style: solid;
	border-color: #e3f5f1;
}
.hero-badge {
	position: absolute;
	inset: 44rpx;
	border-radius: 50%;
	background: #e3f5f1;
	display: flex;
	align-items: center;
	justify-content: center;
}
@keyframes mr-spin {
	to {
		transform: rotate(360deg);
	}
}

.cloud-guide {
	display: flex;
	gap: 24rpx;
	background: #fffdf7;
	border-color: #f0e2c4;
}
.cloud-guide-icon {
	width: 80rpx;
	height: 80rpx;
	border-radius: 20rpx;
	background: #fbf2e1;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.cloud-guide-body {
	flex: 1;
}
.cloud-guide-title {
	display: block;
	font-size: 30rpx;
	font-weight: 600;
	color: #8a5e16;
}
.cloud-guide-desc {
	display: block;
	font-size: 24rpx;
	color: #7a6a4f;
	line-height: 1.8;
	margin-top: 10rpx;
}
.cloud-guide-desc code {
	background: #f3e9d2;
	padding: 2rpx 10rpx;
	border-radius: 6rpx;
	font-size: 22rpx;
	color: #8a5e16;
}
.cloud-guide-actions {
	display: flex;
	gap: 16rpx;
	margin-top: 20rpx;
}

.stat-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 20rpx;
	margin-bottom: 24rpx;
}
@media (min-width: 900px) {
	.stat-grid {
		grid-template-columns: repeat(4, 1fr);
	}
}

.quick-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 20rpx;
}
@media (min-width: 900px) {
	.quick-grid {
		grid-template-columns: repeat(4, 1fr);
	}
}
.quick-item {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	padding: 26rpx;
	border-radius: 20rpx;
	border: 1rpx solid #eef3f2;
	background: #fcfefd;
	transition: all 0.22s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.quick-item:active {
	transform: scale(0.97);
	background: #f1faf8;
}
.quick-icon {
	width: 76rpx;
	height: 76rpx;
	border-radius: 20rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-bottom: 16rpx;
}
.quick-label {
	font-size: 27rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.quick-desc {
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 4rpx;
}

.two-col {
	display: grid;
	grid-template-columns: 1fr;
	gap: 24rpx;
}
@media (min-width: 1100px) {
	.two-col {
		grid-template-columns: 1fr 1fr;
	}
}
.card-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 20rpx;
}
.card-more {
	display: flex;
	align-items: center;
	font-size: 23rpx;
	color: #8fa09c;
}

.recent-item {
	display: flex;
	align-items: center;
	gap: 18rpx;
	padding: 20rpx 0;
	border-bottom: 1rpx solid #f1f5f4;
}
.recent-item:last-child {
	border-bottom: none;
}
.recent-icon {
	width: 72rpx;
	height: 72rpx;
	border-radius: 16rpx;
	background: #e3f5f1;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.recent-icon--blue {
	background: #e9f2f9;
}
.recent-body {
	flex: 1;
	min-width: 0;
}
.recent-title {
	display: block;
	font-size: 26rpx;
	font-weight: 500;
	color: #1e2d2a;
	line-height: 1.5;
}
.recent-meta {
	display: block;
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 6rpx;
}
.recent-status {
	flex-shrink: 0;
	font-size: 20rpx;
	padding: 6rpx 14rpx;
	border-radius: 999rpx;
	background: #eef3f2;
	color: #556763;
}
.st-completed {
	background: #e6f5ee;
	color: #3fa97a;
}
.st-processing,
.st-pending {
	background: #e3f5f1;
	color: #1d9c8c;
}
.st-failed {
	background: #fbeae7;
	color: #d96557;
}

.activity-item {
	display: flex;
	align-items: center;
	gap: 18rpx;
	padding: 18rpx 0;
	border-bottom: 1rpx solid #f1f5f4;
}
.activity-item:last-child {
	border-bottom: none;
}
.activity-dot {
	width: 16rpx;
	height: 16rpx;
	border-radius: 50%;
	flex-shrink: 0;
}
.dot-pending {
	background: #c3cfcb;
}
.dot-processing {
	background: #2fb8a6;
	box-shadow: 0 0 0 6rpx rgba(47, 184, 166, 0.15);
}
.dot-completed {
	background: #3fa97a;
}
.dot-failed {
	background: #d96557;
}
.dot-cancelled {
	background: #a7b5b1;
}
.activity-body {
	flex: 1;
	min-width: 0;
}
.activity-title {
	display: block;
	font-size: 25rpx;
	color: #1e2d2a;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.activity-meta {
	display: block;
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 4rpx;
}
.activity-status {
	font-size: 22rpx;
	font-weight: 500;
	flex-shrink: 0;
}

.skeleton-list {
	padding: 8rpx 0;
}
</style>
