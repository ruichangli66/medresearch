<template>
	<view class="mr-empty" :style="{ padding: padding }">
		<view class="mr-empty-icon">
			<mr-icon :name="icon" :size="44" color="#9fc4bc" :stroke-width="1.5" />
		</view>
		<text class="mr-empty-title">{{ title }}</text>
		<text v-if="desc" class="mr-empty-desc">{{ desc }}</text>
		<view v-if="actionText" class="mr-empty-action" @click="$emit('action')">
			<mr-icon :name="actionIcon" :size="16" color="#1d9c8c" />
			<text class="mr-empty-action-text">{{ actionText }}</text>
		</view>
		<slot />
	</view>
</template>

<script setup>
defineProps({
	icon: { type: String, default: 'folder' },
	title: { type: String, default: '暂无数据' },
	desc: { type: String, default: '' },
	actionText: { type: String, default: '' },
	actionIcon: { type: String, default: 'plus' },
	padding: { type: String, default: '80rpx 40rpx' }
})
defineEmits(['action'])
</script>

<style lang="scss" scoped>
.mr-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	text-align: center;
}
.mr-empty-icon {
	width: 140rpx;
	height: 140rpx;
	border-radius: 50%;
	background: #f1faf8;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-bottom: 24rpx;
}
.mr-empty-title {
	font-size: 30rpx;
	font-weight: 600;
	color: #556763;
}
.mr-empty-desc {
	font-size: 24rpx;
	color: #8fa09c;
	margin-top: 12rpx;
	max-width: 520rpx;
	line-height: 1.7;
}
.mr-empty-action {
	margin-top: 28rpx;
	display: inline-flex;
	align-items: center;
	height: 72rpx;
	padding: 0 32rpx;
	border-radius: 14rpx;
	background: #e3f5f1;
}
.mr-empty-action-text {
	font-size: 26rpx;
	color: #1d9c8c;
	font-weight: 600;
	margin-left: 10rpx;
}
</style>
