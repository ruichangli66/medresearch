<template>
	<mr-layout title="描述性统计" subtitle="集中趋势、离散程度、分布形态与频数表（真实计算）">
		<view v-if="loading" class="mr-card">
			<view class="mr-skeleton" style="height:24rpx;width:60%;margin-bottom:16rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:85%" />
		</view>

		<template v-else>
			<!-- 引擎状态 -->
			<view class="mr-card engine-card" :class="pythonOnline ? 'is-ok' : 'is-off'">
				<mr-icon :name="pythonOnline ? 'checkCircle' : 'alert'" :size="18" :color="pythonOnline ? '#3fa97a' : '#d9932b'" />
				<text class="engine-text">
					{{ pythonOnline ? '本地 Python 统计服务已连接，结果由 pandas/scipy 真实计算。' : '本地 Python 统计服务未启动，描述统计需要该服务。请在设置页查看启动方式（运行 python-service/start.bat）。' }}
				</text>
			</view>

			<!-- 变量选择 -->
			<view class="mr-card">
				<view class="mr-section-title">选择变量（可多选）</view>
				<view class="col-pick-row">
					<text class="pick-all" @click="toggleAll">全选</text>
					<text class="pick-all" @click="selectNumeric">仅数值列</text>
					<text class="pick-all" @click="clearAll">清空</text>
				</view>
				<view class="pick-chips">
					<view
						v-for="c in columns"
						:key="c.name"
						class="pick-chip"
						:class="{ 'is-on': selected.includes(c.name) }"
						@click="toggle(c.name)"
					>
						<mr-icon v-if="selected.includes(c.name)" name="check" :size="13" color="#fff" />
						<text>{{ c.name }}</text>
						<text class="chip-type">{{ typeLabel(c.type) }}</text>
					</view>
				</view>
				<view class="mr-btn mr-btn-primary run-btn" :class="{ 'is-disabled': !selected.length || !pythonOnline || running }" @click="run">
					{{ running ? '计算中…' : `生成描述统计（${selected.length} 个变量）` }}
				</view>
			</view>

			<!-- 数值结果 -->
			<view v-if="result?.numeric && Object.keys(result.numeric).length" class="mr-card">
				<view class="mr-section-title">数值变量统计</view>
				<view v-for="(st, name) in result.numeric" :key="name" class="num-block">
					<view class="num-head">
						<text class="num-name">{{ name }}</text>
						<text class="mr-tag">n={{ st.n }}</text>
						<text v-if="st.missing" class="mr-tag mr-tag--warn">缺失 {{ st.missing }}</text>
					</view>
					<view v-if="st.note" class="num-note">{{ st.note }}</view>
					<view v-else class="num-grid">
						<view class="ng-item"><text class="ng-k">均值 ± 标准差</text><text class="ng-v">{{ fmt(st.mean) }} ± {{ fmt(st.std) }}</text></view>
						<view class="ng-item"><text class="ng-k">中位数</text><text class="ng-v">{{ fmt(st.median) }}</text></view>
						<view class="ng-item"><text class="ng-k">Q1 ~ Q3</text><text class="ng-v">{{ fmt(st.q1) }} ~ {{ fmt(st.q3) }}</text></view>
						<view class="ng-item"><text class="ng-k">四分位距 IQR</text><text class="ng-v">{{ fmt(st.iqr) }}</text></view>
						<view class="ng-item"><text class="ng-k">最小 ~ 最大</text><text class="ng-v">{{ fmt(st.min) }} ~ {{ fmt(st.max) }}</text></view>
						<view class="ng-item"><text class="ng-k">均值 95%CI</text><text class="ng-v">{{ ciText(st.ci95_mean) }}</text></view>
						<view class="ng-item"><text class="ng-k">偏度 Skew</text><text class="ng-v">{{ fmt(st.skew) }}</text></view>
						<view class="ng-item"><text class="ng-k">峰度 Kurtosis</text><text class="ng-v">{{ fmt(st.kurtosis) }}</text></view>
					</view>
				</view>
			</view>

			<!-- 分类结果 -->
			<view v-if="result?.categorical && Object.keys(result.categorical).length" class="mr-card">
				<view class="mr-section-title">分类变量频数表</view>
				<view v-for="(st, name) in result.categorical" :key="name" class="cat-block">
					<view class="num-head">
						<text class="num-name">{{ name }}</text>
						<text class="mr-tag">n={{ st.n }}</text>
						<text class="mr-tag mr-tag--blue">{{ st.unique }} 类</text>
						<text v-if="st.missing" class="mr-tag mr-tag--warn">缺失 {{ st.missing }}</text>
					</view>
					<view class="freq-table">
						<view class="freq-row freq-head"><text class="f-value">取值</text><text class="f-count">频数</text><text class="f-rate">占比</text><text class="f-bar">分布</text></view>
						<view v-for="f in st.frequency" :key="f.value" class="freq-row">
							<text class="f-value mr-ellipsis">{{ f.value }}</text>
							<text class="f-count">{{ f.count }}</text>
							<text class="f-rate">{{ (f.rate * 100).toFixed(1) }}%</text>
							<view class="f-bar"><view class="f-bar-inner" :style="{ width: (f.rate * 100) + '%' }" /></view>
						</view>
					</view>
				</view>
			</view>
		</template>
	</mr-layout>
</template>

<script setup>
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { datasetApi } from '@/api/dataset'
import { pythonApi } from '@/api/python'

const columns = ref([])
const selected = ref([])
const result = ref(null)
const running = ref(false)
const loading = ref(true)
const pythonOnline = ref(false)
let cloudId = ''
let pyId = ''

function typeLabel(t) {
	return { numeric: '数值', categorical: '分类', boolean: '布尔', date: '日期', text: '文本' }[t] || t
}
function fmt(v) {
	if (v === null || v === undefined) return '—'
	const n = Number(v)
	return Number.isNaN(n) ? String(v) : n.toFixed(3).replace(/\.?0+$/, '')
}
function ciText(ci) {
	if (!ci || ci.length !== 2) return '—'
	return `[${fmt(ci[0])}, ${fmt(ci[1])}]`
}

function toggle(name) {
	const i = selected.value.indexOf(name)
	if (i >= 0) selected.value.splice(i, 1)
	else selected.value.push(name)
}
function toggleAll() {
	selected.value = selected.value.length === columns.value.length ? [] : columns.value.map((c) => c.name)
}
function selectNumeric() {
	selected.value = columns.value.filter((c) => c.type === 'numeric').map((c) => c.name)
}
function clearAll() {
	selected.value = []
}

async function run() {
	if (!selected.value.length || running.value) return
	running.value = true
	try {
		const res = await pythonApi.descriptive(pyId, selected.value)
		result.value = res.descriptive || res
	} catch (e) {
		uni.showToast({ title: e.message || '计算失败', icon: 'none' })
	} finally {
		running.value = false
	}
}

onLoad(async (options) => {
	cloudId = options.id || ''
	pyId = options.pyId || ''
	try {
		const detail = await datasetApi.getDetail(cloudId)
		columns.value = detail?.columns || []
		selectNumeric()
	} catch (e) {}
	try {
		const health = await pythonApi.health()
		pythonOnline.value = health?.status === 'ok'
	} catch (e) {
		pythonOnline.value = false
	} finally {
		loading.value = false
	}
})
</script>

<style lang="scss" scoped>
.engine-card { display: flex; align-items: flex-start; }
.engine-card.is-ok { background: #f0faf5; }
.engine-card.is-off { background: #fdf8ee; }
.engine-text { flex: 1; font-size: 23rpx; color: #556763; line-height: 1.6; margin-left: 12rpx; }
.col-pick-row { display: flex; gap: 28rpx; margin-bottom: 16rpx; }
.pick-all { font-size: 23rpx; color: #1d9c8c; }
.pick-chips { display: flex; flex-wrap: wrap; gap: 14rpx; }
.pick-chip { display: inline-flex; align-items: center; height: 60rpx; padding: 0 22rpx; border-radius: 999rpx; border: 1rpx solid #d8e4e0; background: #fff; font-size: 24rpx; color: #556763; }
.pick-chip.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; }
.chip-type { font-size: 19rpx; opacity: .7; margin-left: 8rpx; }
.run-btn { margin-top: 26rpx; width: 100%; }
.run-btn.is-disabled { opacity: .5; }
.num-block { background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 16rpx; padding: 22rpx 24rpx; margin-bottom: 14rpx; }
.num-head { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; margin-bottom: 14rpx; }
.num-name { font-size: 27rpx; font-weight: 600; color: #1e2d2a; margin-right: 6rpx; }
.num-note { font-size: 23rpx; color: #d9932b; }
.num-grid { display: flex; flex-wrap: wrap; gap: 16rpx 28rpx; }
.ng-item { display: flex; flex-direction: column; min-width: 280rpx; }
.ng-k { font-size: 20rpx; color: #8fa09c; }
.ng-v { font-size: 25rpx; color: #1e2d2a; font-weight: 500; margin-top: 2rpx; font-variant-numeric: tabular-nums; }
.cat-block { background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 16rpx; padding: 22rpx 24rpx; margin-bottom: 14rpx; }
.freq-table { border: 1rpx solid #e4eeeb; border-radius: 12rpx; overflow: hidden; }
.freq-row { display: flex; align-items: center; padding: 12rpx 16rpx; border-bottom: 1rpx solid #eef3f2; font-size: 22rpx; }
.freq-row:last-child { border-bottom: none; }
.freq-head { background: #f1f6f4; color: #147a6e; font-weight: 600; }
.f-value { flex: 1.4; min-width: 0; color: #1e2d2a; }
.f-count { width: 90rpx; text-align: right; color: #556763; }
.f-rate { width: 110rpx; text-align: right; color: #556763; }
.f-bar { flex: 1; height: 14rpx; background: #e6efec; border-radius: 7rpx; margin-left: 16rpx; overflow: hidden; }
.f-bar-inner { height: 100%; background: #2fb8a6; border-radius: 7rpx; }
</style>
