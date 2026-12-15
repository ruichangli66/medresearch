<template>
	<mr-layout title="数据可视化" subtitle="基于真实数据聚合的 ECharts 图表（非模拟）">
		<!-- 引擎状态 -->
		<view class="mr-card engine-card" :class="pythonOnline ? 'is-ok' : 'is-off'">
			<mr-icon :name="pythonOnline ? 'checkCircle' : 'alert'" :size="18" :color="pythonOnline ? '#3fa97a' : '#d9932b'" />
			<text class="engine-text">
				{{ pythonOnline ? '本地 Python 服务已连接，图表由真实数据聚合生成。' : '图表生成依赖本地 Python 统计服务，请先运行 python-service/start.bat 启动服务。' }}
			</text>
		</view>

		<!-- 图表类型 -->
		<view class="mr-card">
			<view class="mr-section-title">1. 选择图表类型</view>
			<scroll-view scroll-x class="chart-types" :show-scrollbar="false">
				<view
					v-for="t in chartTypes"
					:key="t.key"
					class="chart-type-chip"
					:class="{ 'is-on': chartType === t.key }"
					@click="selectType(t.key)"
				>
					<mr-icon :name="t.icon" :size="16" :color="chartType === t.key ? '#fff' : '#1d9c8c'" />
					<text>{{ t.label }}</text>
				</view>
			</scroll-view>
			<text class="type-hint">{{ currentType.hint }}</text>
		</view>

		<!-- 变量配置 -->
		<view class="mr-card">
			<view class="mr-section-title">2. 配置变量</view>
			<view v-for="slot in currentSlots" :key="slot.key" class="slot-block">
				<view class="slot-label">
					<text>{{ slot.label }}</text>
					<text v-if="slot.required" class="slot-req">*</text>
					<text v-if="slot.optional" class="slot-opt">可选</text>
				</view>

				<picker
					v-if="slot.kind !== 'multi'"
					mode="selector"
					:range="columnOptions(slot)"
					range-key="name"
					@change="onColumnPick(slot, $event)"
				>
					<view class="picker-box" :class="{ 'is-placeholder': !vars[slot.key] }">
						<text>{{ vars[slot.key] || '请选择变量列' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>

				<view v-else class="multi-chips">
					<view
						v-for="c in columnOptions(slot)"
						:key="c.name"
						class="pick-chip"
						:class="{ 'is-on': (vars[slot.key] || []).includes(c.name) }"
						@click="toggleMulti(slot.key, c.name)"
					>
						<mr-icon v-if="(vars[slot.key] || []).includes(c.name)" name="check" :size="12" color="#fff" />
						<text>{{ c.name }}</text>
					</view>
					<text v-if="!columnOptions(slot).length" class="empty-inline">没有符合类型的列</text>
				</view>
			</view>

			<view class="mr-btn mr-btn-primary run-btn" :class="{ 'is-disabled': running || !pythonUsable }" @click="generate">
				{{ running ? '正在生成图表…' : '生成图表' }}
			</view>
		</view>

		<!-- 图表 -->
		<view v-if="option" class="mr-card chart-card">
			<view class="mr-section-title">{{ chartTitle }}</view>
			<mr-chart :option="option" height="440px" />
			<view class="chart-foot">
				<text>数据来源：{{ dataset?.name || '当前数据集' }} · 由 Python 服务真实聚合</text>
			</view>
		</view>

		<view v-else-if="generated && !running" class="mr-card">
			<mr-empty icon="chart" title="图表生成失败" desc="请检查变量类型是否匹配（如直方图需数值列、箱线图需分组列）。" />
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { datasetApi } from '@/api/dataset'
import { pythonApi } from '@/api/python'

const CHART_TYPES = [
	{
		key: 'histogram', label: '分布直方图', icon: 'chart',
		hint: '展示单个数值变量的频数分布，辅助判断正态性与偏态。',
		slots: [{ key: 'valueColumn', label: '数值变量', accept: 'numeric', required: true }]
	},
	{
		key: 'boxplot', label: '分组箱线图', icon: 'activity',
		hint: '比较不同组的中位数、四分位距与离群值。',
		slots: [
			{ key: 'valueColumn', label: '数值变量', accept: 'numeric', required: true },
			{ key: 'groupColumn', label: '分组变量', accept: 'categorical', required: true }
		]
	},
	{
		key: 'scatter', label: '散点图+拟合', icon: 'target',
		hint: '观察两个数值变量的相关趋势，并叠加线性拟合线。',
		slots: [
			{ key: 'xColumn', label: 'X 变量', accept: 'numeric', required: true },
			{ key: 'yColumn', label: 'Y 变量', accept: 'numeric', required: true }
		]
	},
	{
		key: 'bar', label: '分类频数柱状图', icon: 'grid',
		hint: '展示分类变量各类别的频数（最多前 20 类）。',
		slots: [{ key: 'column', label: '分类变量', accept: 'categorical', required: true }]
	},
	{
		key: 'heatmap_corr', label: '相关热力图', icon: 'layers',
		hint: '数值变量两两 Pearson 相关系数矩阵（-1~1）。',
		slots: [{ key: 'columns', label: '数值变量（多选，留空默认全部数值列）', kind: 'multi', accept: 'numeric', optional: true }]
	},
	{
		key: 'heatmap_table', label: '列联表热力图', icon: 'table',
		hint: '两个分类变量交叉频数的热力图，配合卡方检验使用。',
		slots: [
			{ key: 'rowColumn', label: '行变量', accept: 'categorical', required: true },
			{ key: 'colColumn', label: '列变量', accept: 'categorical', required: true }
		]
	}
]

const dataset = ref(null)
const columns = ref([])
const chartType = ref('histogram')
const vars = ref({})
const option = ref(null)
const chartTitle = ref('')
const running = ref(false)
const generated = ref(false)
const pythonOnline = ref(false)
let cloudId = ''
let pyId = ''

const currentType = computed(() => CHART_TYPES.find((t) => t.key === chartType.value) || CHART_TYPES[0])
const currentSlots = computed(() => currentType.value.slots)
const pythonUsable = computed(() => pythonOnline.value && !!pyId)

function columnOptions(slot) {
	let opts = columns.value
	if (slot.accept === 'numeric') opts = opts.filter((c) => c.type === 'numeric')
	else if (slot.accept === 'categorical') opts = opts.filter((c) => ['categorical', 'boolean', 'text'].includes(c.type))
	if (!opts.length) opts = columns.value
	return opts
}
function onColumnPick(slot, e) {
	const opts = columnOptions(slot)
	const c = opts[e.detail.value]
	if (c) vars.value[slot.key] = c.name
}
function toggleMulti(key, name) {
	const arr = vars.value[key] || []
	const i = arr.indexOf(name)
	if (i >= 0) arr.splice(i, 1)
	else arr.push(name)
	vars.value[key] = [...arr]
}
function selectType(key) {
	chartType.value = key
	vars.value = {}
	option.value = null
	generated.value = false
}

async function generate() {
	if (running.value) return
	for (const s of currentSlots.value) {
		if (!s.required) continue
		const v = vars.value[s.key]
		const empty = s.kind === 'multi' ? !Array.isArray(v) || !v.length : !v
		if (empty) {
			uni.showToast({ title: `请选择：${s.label.replace(/（.*?）/g, '')}`, icon: 'none' })
			return
		}
	}
	running.value = true
	generated.value = false
	try {
		const variables = {}
		currentSlots.value.forEach((s) => {
			const v = vars.value[s.key]
			if (s.kind === 'multi') {
				if (Array.isArray(v) && v.length) variables[s.key] = v
			} else if (v) variables[s.key] = v
		})
		const res = await pythonApi.chartData({ datasetId: pyId, chartType: chartType.value, variables })
		option.value = res.option
		chartTitle.value = res.option?.title?.text || currentType.value.label
		generated.value = true
	} catch (e) {
		option.value = null
		generated.value = true
		uni.showModal({ title: '图表生成失败', content: e.message || '请检查变量类型与数据。', showCancel: false })
	} finally {
		running.value = false
	}
}

onLoad(async (options) => {
	cloudId = options.id || ''
	pyId = options.pyId || ''
	try {
		const detail = await datasetApi.getDetail(cloudId)
		dataset.value = detail
		columns.value = detail?.columns || []
	} catch (e) {}
	try {
		const health = await pythonApi.health()
		pythonOnline.value = health?.status === 'ok'
	} catch (e) {
		pythonOnline.value = false
	}
})
</script>

<style lang="scss" scoped>
.engine-card { display: flex; align-items: flex-start; }
.engine-card.is-ok { background: #f0faf5; }
.engine-card.is-off { background: #fdf8ee; }
.engine-text { flex: 1; font-size: 23rpx; color: #556763; line-height: 1.6; margin-left: 12rpx; }
.chart-types { white-space: nowrap; margin-bottom: 14rpx; }
.chart-type-chip { display: inline-flex; align-items: center; height: 66rpx; padding: 0 24rpx; margin-right: 14rpx; border-radius: 999rpx; background: #fff; border: 1rpx solid #e0eae7; font-size: 24rpx; color: #556763; }
.chart-type-chip text { margin-left: 8rpx; }
.chart-type-chip.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; font-weight: 600; }
.type-hint { display: block; font-size: 22rpx; color: #8fa09c; line-height: 1.6; }
.slot-block { margin-bottom: 22rpx; }
.slot-label { display: flex; align-items: center; font-size: 24rpx; color: #3a4d49; margin-bottom: 12rpx; }
.slot-req { color: #d96557; margin-left: 6rpx; }
.slot-opt { font-size: 19rpx; color: #a7b5b1; margin-left: 10rpx; }
.picker-box { display: flex; align-items: center; justify-content: space-between; min-height: 80rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; font-size: 25rpx; color: #1e2d2a; }
.picker-box.is-placeholder { color: #a7b5b1; }
.multi-chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.pick-chip { display: inline-flex; align-items: center; height: 58rpx; padding: 0 20rpx; border-radius: 999rpx; border: 1rpx solid #d8e4e0; background: #fff; font-size: 23rpx; color: #556763; }
.pick-chip.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; }
.pick-chip text { margin-left: 6rpx; }
.run-btn { width: 100%; margin-top: 6rpx; }
.run-btn.is-disabled { opacity: .5; }
.chart-card { padding-bottom: 16rpx; }
.chart-foot { margin-top: 10rpx; text-align: center; font-size: 20rpx; color: #a7b5b1; }
.empty-inline { font-size: 22rpx; color: #a7b5b1; }
</style>
