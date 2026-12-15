<template>
	<view class="mr-chart-wrap" :style="{ height: height }">
		<!-- #ifdef H5 -->
		<view :id="chartId" class="mr-chart-canvas" :style="{ height: height }"></view>
		<!-- #endif -->
		<!-- #ifndef H5 -->
		<view class="mr-chart-fallback">
			<mr-icon name="chart" :size="36" color="#9fc4bc" />
			<text class="mr-chart-fallback-text">图表在 H5 / App 端支持交互查看</text>
		</view>
		<!-- #endif -->
	</view>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'

/**
 * ECharts 跨端封装。
 * H5 端使用 echarts（npm 依赖）；小程序/App 端预留 lime-echart 适配位，
 * 第一阶段以 H5 为主要验证与交付端。
 */
const props = defineProps({
	option: { type: Object, default: () => ({}) },
	height: { type: String, default: '360px' }
})

const chartId = 'mr-chart-' + Math.random().toString(36).slice(2, 10)
let chartInstance = null
let echartsLib = null

async function render() {
	// #ifdef H5
	try {
		if (!echartsLib) echartsLib = await import('echarts')
		const el = document.getElementById(chartId)
		if (!el) return
		if (!chartInstance) chartInstance = echartsLib.init(el)
		chartInstance.setOption(props.option || {}, true)
	} catch (e) {
		console.error('[mr-chart] render failed', e)
	}
	// #endif
}

function resize() {
	// #ifdef H5
	chartInstance && chartInstance.resize()
	// #endif
}

onMounted(() => {
	nextTick(render)
	// #ifdef H5
	window.addEventListener('resize', resize)
	// #endif
})

onBeforeUnmount(() => {
	// #ifdef H5
	window.removeEventListener('resize', resize)
	if (chartInstance) {
		chartInstance.dispose()
		chartInstance = null
	}
	// #endif
})

watch(
	() => props.option,
	() => nextTick(render),
	{ deep: true }
)
</script>

<style lang="scss" scoped>
.mr-chart-wrap {
	width: 100%;
	position: relative;
}
.mr-chart-canvas {
	width: 100%;
}
.mr-chart-fallback {
	height: 100%;
	min-height: 200px;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 16rpx;
	background: #f8fbfa;
	border-radius: 16rpx;
}
.mr-chart-fallback-text {
	font-size: 24rpx;
	color: #8fa09c;
}
</style>
