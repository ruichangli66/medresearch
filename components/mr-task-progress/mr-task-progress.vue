<template>
	<view class="mr-task" :class="'is-' + task.status">
		<view class="mr-task-head">
			<view class="mr-task-status-dot" :class="'dot-' + task.status">
				<view v-if="task.status === 'processing' || task.status === 'pending'" class="mr-task-spinner" />
				<mr-icon v-else-if="task.status === 'completed'" name="check" :size="14" color="#fff" :stroke-width="2.6" />
				<mr-icon v-else-if="task.status === 'failed'" name="close" :size="14" color="#fff" :stroke-width="2.6" />
				<mr-icon v-else name="clock" :size="13" color="#fff" :stroke-width="2.4" />
			</view>
			<text class="mr-task-step">{{ task.current_step || statusText }}</text>
			<text class="mr-task-percent">{{ Math.round(task.progress || 0) }}%</text>
		</view>
		<view class="mr-task-bar">
			<view class="mr-task-bar-inner" :class="'bar-' + task.status" :style="{ width: barWidth }" />
		</view>
		<text v-if="task.status === 'failed' && task.error_message" class="mr-task-error">
			{{ task.error_message }}
		</text>
		<view v-if="showActions && (task.status === 'failed' || task.status === 'processing' || task.status === 'pending')" class="mr-task-actions">
			<view v-if="task.status === 'failed'" class="mr-task-btn" @click="$emit('retry', task.task_id)">
				<mr-icon name="refresh" :size="14" color="#1d9c8c" />
				<text>重试</text>
			</view>
			<view v-if="task.status === 'processing' || task.status === 'pending'" class="mr-task-btn mr-task-btn--danger" @click="$emit('cancel', task.task_id)">
				<mr-icon name="close" :size="14" color="#d96557" />
				<text>取消任务</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { computed } from 'vue'
import { TASK_STATUS_TEXT } from '@/utils/constants'

const props = defineProps({
	task: { type: Object, default: () => ({}) },
	showActions: { type: Boolean, default: true }
})
defineEmits(['retry', 'cancel'])

const statusText = computed(() => TASK_STATUS_TEXT[props.task.status] || '处理中')
const barWidth = computed(() => {
	const p = Number(props.task.progress || 0)
	if (props.task.status === 'completed') return '100%'
	if (props.task.status === 'failed') return '100%'
	return Math.max(4, Math.min(96, p)) + '%'
})
</script>

<style lang="scss" scoped>
.mr-task {
	padding: 24rpx;
	border-radius: 18rpx;
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
}
.mr-task-head {
	display: flex;
	align-items: center;
}
.mr-task-status-dot {
	width: 40rpx;
	height: 40rpx;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-right: 16rpx;
	flex-shrink: 0;
}
.dot-pending {
	background: #c3cfcb;
}
.dot-processing {
	background: #2fb8a6;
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
.mr-task-spinner {
	width: 20rpx;
	height: 20rpx;
	border: 3rpx solid rgba(255, 255, 255, 0.4);
	border-top-color: #fff;
	border-radius: 50%;
	animation: mr-spin 0.8s linear infinite;
}
@keyframes mr-spin {
	to {
		transform: rotate(360deg);
	}
}
.mr-task-step {
	flex: 1;
	font-size: 26rpx;
	color: #1e2d2a;
	font-weight: 500;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.mr-task-percent {
	font-size: 24rpx;
	color: #1d9c8c;
	font-weight: 600;
	font-variant-numeric: tabular-nums;
}
.mr-task-bar {
	margin-top: 18rpx;
	height: 12rpx;
	border-radius: 6rpx;
	background: #e6efec;
	overflow: hidden;
}
.mr-task-bar-inner {
	height: 100%;
	border-radius: 6rpx;
	background: #2fb8a6;
	transition: width 0.4s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.bar-completed {
	background: #3fa97a;
}
.bar-failed {
	background: #d96557;
}
.mr-task-error {
	display: block;
	margin-top: 14rpx;
	font-size: 23rpx;
	color: #d96557;
	line-height: 1.6;
}
.mr-task-actions {
	display: flex;
	gap: 16rpx;
	margin-top: 18rpx;
}
.mr-task-btn {
	display: inline-flex;
	align-items: center;
	height: 56rpx;
	padding: 0 24rpx;
	border-radius: 12rpx;
	background: #e3f5f1;
	font-size: 23rpx;
	color: #1d9c8c;
	font-weight: 500;
}
.mr-task-btn text {
	margin-left: 8rpx;
}
.mr-task-btn--danger {
	background: #fbeae7;
	color: #d96557;
}
</style>
