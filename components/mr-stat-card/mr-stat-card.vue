<template>
	<view class="mr-stat-card" :class="['tone-' + tone, { 'is-clickable': clickable }]" @click="onClick">
		<view class="mr-stat-icon">
			<mr-icon :name="icon" :size="24" :color="iconColor" :stroke-width="1.9" />
		</view>
		<view class="mr-stat-body">
			<text class="mr-stat-label">{{ label }}</text>
			<view class="mr-stat-value-row">
				<text class="mr-stat-value">{{ displayValue }}</text>
				<text v-if="unit" class="mr-stat-unit">{{ unit }}</text>
			</view>
			<text v-if="sub" class="mr-stat-sub">{{ sub }}</text>
		</view>
		<view v-if="trend !== null && trend !== undefined" class="mr-stat-trend" :class="trend >= 0 ? 'up' : 'down'">
			<mr-icon :name="trend >= 0 ? 'arrowRight' : 'arrowRight'" :size="12" :color="trend >= 0 ? '#3fa97a' : '#d96557'" />
			<text>{{ Math.abs(trend) }}%</text>
		</view>
	</view>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
	label: { type: String, default: '' },
	value: { type: [Number, String], default: 0 },
	unit: { type: String, default: '' },
	sub: { type: String, default: '' },
	icon: { type: String, default: 'chart' },
	tone: { type: String, default: 'primary' }, // primary | blue | success | warn
	trend: { type: Number, default: null },
	clickable: { type: Boolean, default: false }
})
const emit = defineEmits(['click'])

const displayValue = computed(() => {
	if (props.value === null || props.value === undefined || props.value === '') return '—'
	return props.value
})

const toneColorMap = {
	primary: { bg: '#e3f5f1', color: '#1d9c8c' },
	blue: { bg: '#e9f2f9', color: '#4a90c2' },
	success: { bg: '#e6f5ee', color: '#3fa97a' },
	warn: { bg: '#fbf2e1', color: '#d9932b' }
}
const iconColor = computed(() => toneColorMap[props.tone]?.color || '#1d9c8c')

function onClick() {
	if (props.clickable) emit('click')
}
</script>

<style lang="scss" scoped>
.mr-stat-card {
	position: relative;
	background: #fff;
	border-radius: 24rpx;
	padding: 28rpx;
	border: 1rpx solid rgba(228, 238, 235, 0.8);
	box-shadow: 0 4rpx 24rpx rgba(30, 45, 42, 0.05);
	display: flex;
	align-items: flex-start;
	gap: 20rpx;
	transition: all 0.25s cubic-bezier(0.22, 0.61, 0.36, 1);
	overflow: hidden;
}
.mr-stat-card.is-clickable:active {
	transform: scale(0.98);
	box-shadow: 0 10rpx 36rpx rgba(29, 156, 140, 0.14);
}
.mr-stat-icon {
	width: 84rpx;
	height: 84rpx;
	border-radius: 22rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.tone-primary .mr-stat-icon {
	background: #e3f5f1;
}
.tone-blue .mr-stat-icon {
	background: #e9f2f9;
}
.tone-success .mr-stat-icon {
	background: #e6f5ee;
}
.tone-warn .mr-stat-icon {
	background: #fbf2e1;
}
.mr-stat-body {
	flex: 1;
	min-width: 0;
}
.mr-stat-label {
	font-size: 24rpx;
	color: #8fa09c;
}
.mr-stat-value-row {
	display: flex;
	align-items: baseline;
	margin-top: 6rpx;
}
.mr-stat-value {
	font-size: 48rpx;
	font-weight: 700;
	color: #1e2d2a;
	line-height: 1.1;
	font-variant-numeric: tabular-nums;
}
.mr-stat-unit {
	font-size: 22rpx;
	color: #8fa09c;
	margin-left: 8rpx;
}
.mr-stat-sub {
	display: block;
	font-size: 22rpx;
	color: #8fa09c;
	margin-top: 8rpx;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.mr-stat-trend {
	position: absolute;
	top: 24rpx;
	right: 24rpx;
	display: flex;
	align-items: center;
	font-size: 20rpx;
	font-weight: 600;
}
.mr-stat-trend.up {
	color: #3fa97a;
}
.mr-stat-trend.down {
	color: #d96557;
}
</style>
