<template>
	<mr-layout title="任务中心" subtitle="云端异步执行，关闭页面后任务仍会继续">
		<!-- 状态筛选 -->
		<view class="mr-card filter-card">
			<scroll-view scroll-x class="filter-scroll" :show-scrollbar="false">
				<view
					v-for="t in tabs"
					:key="t.value"
					class="filter-tab"
					:class="{ 'is-active': activeTab === t.value }"
					@click="switchTab(t.value)"
				>
					<text>{{ t.label }}</text>
					<text v-if="counts[t.value] != null" class="filter-count">{{ counts[t.value] }}</text>
				</view>
			</scroll-view>
			<view class="filter-tip">
				<mr-icon name="info" :size="15" color="#8fa09c" />
				<text class="filter-tip-text">任务由云端运行，页面仅负责展示进度；异常中断的任务会由定时 worker 自动补偿。</text>
			</view>
		</view>

		<!-- 任务列表 -->
		<view v-if="loading && !tasks.length" class="mr-card">
			<view v-for="i in 3" :key="i" class="skeleton-row">
				<view class="mr-skeleton" style="width:72rpx;height:72rpx;border-radius:18rpx" />
				<view style="flex:1;margin-left:20rpx">
					<view class="mr-skeleton" style="height:28rpx;width:55%;margin-bottom:14rpx" />
					<view class="mr-skeleton" style="height:22rpx;width:90%" />
				</view>
			</view>
		</view>

		<mr-empty
			v-else-if="!tasks.length"
			icon="task"
			title="暂无任务"
			desc="上传论文、导入数据或生成报告后，可在这里查看实时进度与历史记录。"
			action-text="去上传论文"
			@action="go('/pages/literature/upload')"
		/>

		<view v-else>
			<view v-for="task in tasks" :key="task.task_id" class="mr-card task-card">
				<view class="task-main" @click="openTask(task)">
					<view class="task-icon" :class="'icon-' + task.task_type">
						<mr-icon :name="typeIcon(task.task_type)" :size="22" color="#fff" />
					</view>
					<view class="task-body">
						<view class="task-title-row">
							<text class="task-title mr-ellipsis">{{ task.title || typeText(task.task_type) }}</text>
							<text class="task-status" :class="'st-' + task.status">{{ statusText(task.status) }}</text>
						</view>
						<text class="task-meta">{{ typeText(task.task_type) }} · {{ formatRelative(task.created_at) }}</text>
						<mr-task-progress
							v-if="['pending','processing','failed'].includes(task.status)"
							:task="task"
							:show-actions="false"
							class="task-progress"
						/>
						<view v-else class="task-done">
							<mr-icon name="checkCircle" :size="15" color="#3fa97a" />
							<text class="task-done-text">{{ task.current_step || '已完成' }}</text>
						</view>
						<text v-if="task.status === 'failed' && task.error_message" class="task-error mr-ellipsis-2">
							{{ task.error_message }}
						</text>
					</view>
					<mr-icon name="chevronRight" :size="18" color="#c3cfcb" />
				</view>

				<view class="task-actions">
					<view v-if="task.status === 'failed'" class="task-action" @click="retry(task)">
						<mr-icon name="refresh" :size="15" color="#1d9c8c" /><text>重试</text>
					</view>
					<view v-if="['pending','processing'].includes(task.status)" class="task-action task-action--danger" @click="cancel(task)">
						<mr-icon name="close" :size="15" color="#d96557" /><text>取消</text>
					</view>
					<view v-if="task.status === 'completed'" class="task-action" @click="openTask(task)">
						<mr-icon name="eye" :size="15" color="#1d9c8c" /><text>查看结果</text>
					</view>
					<view class="task-action" @click="toggleLogs(task)">
						<mr-icon name="file" :size="15" color="#8fa09c" /><text>{{ expandedId === task.task_id ? '收起日志' : '日志' }}</text>
					</view>
				</view>

				<view v-if="expandedId === task.task_id" class="task-logs">
					<view v-if="logsLoading" class="logs-loading"><view class="mr-spinner" style="width:32rpx;height:32rpx;border-width:3rpx" /></view>
					<template v-else>
						<text v-if="!logs.length" class="logs-empty">暂无详细日志</text>
						<view v-for="(log, i) in logs" :key="i" class="log-line">
							<text class="log-time">{{ formatDate(log.created_at, true) }}</text>
							<text class="log-msg">{{ log.message || log.step || JSON.stringify(log).slice(0, 200) }}</text>
						</view>
					</template>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import { taskApi } from '@/api/task'
import { TASK_TYPE_TEXT, TASK_STATUS_TEXT } from '@/utils/constants'
import { formatRelative, formatDate } from '@/utils/format'

const tabs = [
	{ value: 'all', label: '全部' },
	{ value: 'active', label: '进行中' },
	{ value: 'completed', label: '已完成' },
	{ value: 'failed', label: '失败' }
]
const activeTab = ref('all')
const tasks = ref([])
const loading = ref(false)
const expandedId = ref('')
const logs = ref([])
const logsLoading = ref(false)
let timer = null

const counts = computed(() => {
	const c = { all: tasks.value.length }
	c.active = tasks.value.filter((t) => ['pending', 'processing'].includes(t.status)).length
	c.completed = tasks.value.filter((t) => t.status === 'completed').length
	c.failed = tasks.value.filter((t) => t.status === 'failed').length
	return c
})

const filteredTasks = computed(() => {
	if (activeTab.value === 'all') return tasks.value
	if (activeTab.value === 'active') return tasks.value.filter((t) => ['pending', 'processing'].includes(t.status))
	return tasks.value.filter((t) => t.status === activeTab.value)
})

function typeText(type) {
	return TASK_TYPE_TEXT[type] || '科研任务'
}
function statusText(s) {
	return TASK_STATUS_TEXT[s] || s
}
function typeIcon(type) {
	if (type.includes('literature') || type.includes('pdf')) return 'book'
	if (type.includes('data')) return 'database'
	if (type.includes('statistic') || type.includes('joint')) return 'sigma'
	if (type.includes('report')) return 'report'
	if (type.includes('chat')) return 'chat'
	return 'task'
}

async function load() {
	loading.value = true
	try {
		const res = await taskApi.listMyTasks({ page: 1, pageSize: 50 })
		tasks.value = res?.list || res?.data || (Array.isArray(res) ? res : [])
	} catch (e) {
		tasks.value = []
	} finally {
		loading.value = false
	}
}

function switchTab(v) {
	activeTab.value = v
}

function startPolling() {
	stopPolling()
	timer = setInterval(() => {
		if (tasks.value.some((t) => ['pending', 'processing'].includes(t.status))) load()
	}, 4000)
}
function stopPolling() {
	if (timer) {
		clearInterval(timer)
		timer = null
	}
}

async function cancel(task) {
	const ok = await new Promise((resolve) => {
		uni.showModal({ title: '取消任务', content: `确定取消「${task.title || typeText(task.task_type)}」吗？`, success: (r) => resolve(r.confirm) })
	})
	if (!ok) return
	try {
		await taskApi.cancel(task.task_id)
		uni.showToast({ title: '已取消', icon: 'none' })
		load()
	} catch (e) {}
}

async function retry(task) {
	try {
		await taskApi.retry(task.task_id)
		uni.showToast({ title: '已重新提交', icon: 'none' })
		load()
	} catch (e) {}
}

async function toggleLogs(task) {
	if (expandedId.value === task.task_id) {
		expandedId.value = ''
		logs.value = []
		return
	}
	expandedId.value = task.task_id
	logsLoading.value = true
	try {
		const res = await taskApi.getLogs(task.task_id)
		logs.value = res?.logs || res?.data?.logs || []
	} catch (e) {
		logs.value = []
	} finally {
		logsLoading.value = false
	}
}

function openTask(task) {
	const type = task.task_type
	if (type === 'literature_parse' || type === 'pdf_extract') {
		if (task.biz_id) uni.navigateTo({ url: `/pages/literature/detail?id=${task.biz_id}` })
		else uni.navigateTo({ url: '/pages/literature/list' })
	} else if (type === 'data_import' || type === 'data_quality') {
		if (task.biz_id) uni.navigateTo({ url: `/pages/analysis/quality?id=${task.biz_id}` })
		else uni.navigateTo({ url: '/pages/analysis/list' })
	} else if (type === 'statistics' || type === 'joint_analysis') {
		if (task.result_id) uni.navigateTo({ url: `/pages/analysis/inferential?resultId=${task.result_id}` })
		else uni.navigateTo({ url: '/pages/analysis/list' })
	} else if (type === 'report_generate') {
		uni.navigateTo({ url: '/pages/report/index' })
	} else {
		uni.showToast({ title: '该任务暂无独立详情页', icon: 'none' })
	}
}

function go(url) {
	uni.navigateTo({ url })
}

onShow(() => {
	load().then(startPolling)
})
onHide(stopPolling)
onBeforeUnmount(stopPolling)
</script>

<style lang="scss" scoped>
.filter-card {
	padding: 24rpx 28rpx;
}
.filter-scroll {
	white-space: nowrap;
}
.filter-tab {
	display: inline-flex;
	align-items: center;
	height: 64rpx;
	padding: 0 28rpx;
	margin-right: 16rpx;
	border-radius: 999rpx;
	background: #f1f6f4;
	font-size: 25rpx;
	color: #556763;
}
.filter-tab.is-active {
	background: #2fb8a6;
	color: #fff;
	font-weight: 600;
}
.filter-count {
	margin-left: 10rpx;
	font-size: 21rpx;
	opacity: 0.8;
}
.filter-tip {
	display: flex;
	align-items: flex-start;
	margin-top: 18rpx;
}
.filter-tip-text {
	font-size: 21rpx;
	color: #8fa09c;
	margin-left: 8rpx;
	line-height: 1.5;
}
.skeleton-row {
	display: flex;
	align-items: center;
	padding: 16rpx 0;
}
.task-card {
	padding: 28rpx;
}
.task-main {
	display: flex;
	align-items: flex-start;
}
.task-icon {
	width: 80rpx;
	height: 80rpx;
	border-radius: 20rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	margin-right: 20rpx;
	background: #2fb8a6;
}
.icon-literature_parse,
.icon-pdf_extract {
	background: #6fa8c9;
}
.icon-data_import,
.icon-data_quality {
	background: #3fa97a;
}
.icon-statistics,
.icon-joint_analysis {
	background: #8e7cc3;
}
.icon-report_generate {
	background: #d9932b;
}
.task-body {
	flex: 1;
	min-width: 0;
}
.task-title-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.task-title {
	font-size: 29rpx;
	font-weight: 600;
	color: #1e2d2a;
	flex: 1;
	margin-right: 16rpx;
}
.task-status {
	font-size: 21rpx;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
	flex-shrink: 0;
}
.st-pending { background: #eef3f2; color: #8fa09c; }
.st-processing { background: #e3f5f1; color: #1d9c8c; }
.st-completed { background: #e6f5ee; color: #3fa97a; }
.st-failed { background: #fbeae7; color: #d96557; }
.st-cancelled { background: #eef3f2; color: #8fa09c; }
.task-meta {
	display: block;
	font-size: 22rpx;
	color: #8fa09c;
	margin: 6rpx 0 14rpx;
}
.task-progress {
	margin-top: 4rpx;
}
.task-done {
	display: flex;
	align-items: center;
}
.task-done-text {
	font-size: 23rpx;
	color: #3fa97a;
	margin-left: 8rpx;
}
.task-error {
	display: block;
	margin-top: 12rpx;
	font-size: 22rpx;
	color: #d96557;
	line-height: 1.5;
}
.task-actions {
	display: flex;
	gap: 28rpx;
	margin-top: 20rpx;
	padding-top: 18rpx;
	border-top: 1rpx solid #f0f5f3;
}
.task-action {
	display: inline-flex;
	align-items: center;
	font-size: 24rpx;
	color: #1d9c8c;
}
.task-action text {
	margin-left: 8rpx;
}
.task-action--danger {
	color: #d96557;
}
.task-logs {
	margin-top: 18rpx;
	padding: 20rpx;
	background: #f8fbfa;
	border-radius: 14rpx;
}
.logs-loading {
	display: flex;
	justify-content: center;
	padding: 16rpx;
}
.logs-empty {
	font-size: 23rpx;
	color: #8fa09c;
}
.log-line {
	display: flex;
	font-size: 21rpx;
	line-height: 1.7;
}
.log-time {
	color: #a7b5b1;
	margin-right: 16rpx;
	flex-shrink: 0;
}
.log-msg {
	color: #556763;
	flex: 1;
}
</style>
