<template>
	<mr-layout title="数据规律与特点" subtitle="本地 Python 真实扫描：分布、相关、组间差异、关联、缺失与异常">
		<!-- 引擎状态 -->
		<view class="mr-card engine-card" :class="pythonOnline ? 'is-ok' : 'is-off'">
			<mr-icon :name="pythonOnline ? 'checkCircle' : 'alert'" :size="18" :color="pythonOnline ? '#3fa97a' : '#d9932b'" />
			<text class="engine-text">
				{{ pythonOnline ? '本地 Python 服务已连接，规律由真实数据计算。' : '规律发现依赖本地 Python 统计服务，请先运行 python-service/start.bat。' }}
			</text>
		</view>

		<!-- 加载 -->
		<view v-if="loading" class="mr-card">
			<view class="loading-box">
				<view class="mr-spinner" />
				<text class="loading-text">正在扫描数据并发现规律…</text>
			</view>
		</view>

		<!-- 错误 / 缺数据集 -->
		<view v-else-if="error" class="mr-card">
			<mr-empty icon="alert" title="暂时无法生成规律" :desc="error" action-text="重新加载" @action="loadPatterns" />
		</view>

		<template v-else-if="result">
			<!-- 数据特点画像 -->
			<view class="mr-card">
				<view class="mr-section-title">数据特点画像<text v-if="datasetName" class="title-sub">· {{ datasetName }}</text></view>
				<view class="profile-grid">
					<view class="pf-item"><text class="pf-num">{{ profile.rowCount }}</text><text class="pf-label">记录行</text></view>
					<view class="pf-item"><text class="pf-num">{{ profile.columnCount }}</text><text class="pf-label">字段列</text></view>
					<view class="pf-item"><text class="pf-num pf-num--teal">{{ profile.numericCount }}</text><text class="pf-label">数值列</text></view>
					<view class="pf-item"><text class="pf-num pf-num--blue">{{ profile.categoricalCount }}</text><text class="pf-label">分类/布尔</text></view>
					<view class="pf-item"><text class="pf-num" :class="profile.missingRate > 0.2 ? 'pf-num--warn' : ''">{{ (profile.missingRate * 100).toFixed(1) }}%</text><text class="pf-label">缺失率</text></view>
					<view class="pf-item"><text class="pf-num" :class="profile.duplicateRows ? 'pf-num--warn' : ''">{{ profile.duplicateRows }}</text><text class="pf-label">重复行</text></view>
				</view>
				<view class="type-line">
					<text class="mr-tag">数值 {{ profile.numericCount }}</text>
					<text class="mr-tag mr-tag--blue">分类 {{ (profile.categoricalCount || 0) - (profile.booleanCount || 0) }}</text>
					<text v-if="profile.booleanCount" class="mr-tag mr-tag--blue">布尔 {{ profile.booleanCount }}</text>
					<text v-if="profile.dateCount" class="mr-tag mr-tag--gray">日期 {{ profile.dateCount }}</text>
					<text v-if="profile.textCount" class="mr-tag mr-tag--gray">文本 {{ profile.textCount }}</text>
					<text v-if="profile.qualityScore != null" class="mr-tag" :class="profile.qualityScore >= 85 ? '' : 'mr-tag--warn'">质量分 {{ profile.qualityScore }}</text>
				</view>

				<view v-if="profile.groupBalance?.length" class="balance-box">
					<text class="balance-title">分组均衡性</text>
					<view v-for="g in profile.groupBalance" :key="g.column" class="balance-row">
						<text class="balance-name mr-ellipsis">{{ g.column }}</text>
						<text class="balance-meta">{{ g.categories }} 类 · 最大占比 {{ (g.topRate * 100).toFixed(0) }}% · 最小组 {{ g.minGroup }}</text>
						<text class="mr-tag" :class="g.balanced ? '' : 'mr-tag--warn'">{{ g.balanced ? '较均衡' : '不均衡' }}</text>
					</view>
				</view>
			</view>

			<!-- 规则摘要 -->
			<view class="mr-card summary-card">
				<view class="mr-section-title">客观规律摘要</view>
				<text class="summary-text">{{ result.summary }}</text>
				<view class="count-chips">
					<text class="count-chip" v-for="(v, k) in result.counts" :key="k">{{ typeLabel(k) }} {{ v }}</text>
				</view>
			</view>

			<!-- 类型筛选 -->
			<view class="mr-card">
				<scroll-view scroll-x class="type-tabs" :show-scrollbar="false">
					<view
						v-for="t in TYPE_TABS"
						:key="t.key"
						class="type-tab"
						:class="{ 'is-on': activeType === t.key }"
						@click="activeType = t.key"
					>
						<text>{{ t.label }}</text>
						<text v-if="t.key !== 'all'" class="tab-count">{{ result.counts[t.key] || 0 }}</text>
					</view>
				</scroll-view>

				<view v-if="!filteredPatterns.length" class="no-pattern">该类型下未发现达到阈值的规律。</view>

				<view v-for="p in filteredPatterns" :key="p.id" class="pattern-card" :class="'lv-' + p.level">
					<view class="p-head">
						<view class="p-icon">
							<mr-icon :name="iconOf(p.type)" :size="16" :color="colorOf(p.level)" />
						</view>
						<view class="p-title-wrap">
							<text class="p-title">{{ p.title }}</text>
							<text class="p-type">{{ typeLabel(p.type) }}</text>
						</view>
					</view>
					<text class="p-detail">{{ p.detail }}</text>
					<view v-if="metricList(p).length" class="p-metrics">
						<view v-for="m in metricList(p)" :key="m.label" class="metric-item">
							<text class="m-k">{{ m.label }}</text>
							<text class="m-v">{{ m.value }}</text>
						</view>
					</view>
				</view>
			</view>

			<!-- AI 解读 -->
			<view class="mr-card ai-card">
				<view class="ai-head">
					<view class="ai-title-wrap">
						<mr-icon name="sparkles" :size="20" color="#1d9c8c" />
						<text class="ai-title">AI 深度解读</text>
					</view>
					<view v-if="!aiText && !aiLoading" class="ai-btn" @click="askAi">
						<text>生成解读</text>
					</view>
				</view>
				<view v-if="aiLoading" class="ai-loading">
					<view class="mr-spinner" />
					<text>AI 正在结合真实统计结果解读数据特点与规律…</text>
				</view>
				<view v-else-if="aiError" class="ai-error">
					<mr-icon name="alert" :size="16" color="#d9932b" />
					<text class="ai-error-text">{{ aiError }}</text>
				</view>
				<view v-else-if="aiText" class="ai-body">{{ aiText }}</view>
				<text v-else class="ai-hint">AI 仅基于上方真实扫描结果解读，不会编造数字；相关不等于因果，自动扫描为探索性分析。</text>
			</view>

			<view class="disclaimer">{{ result.disclaimer }}</view>
		</template>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { pythonApi } from '@/api/python'
import { analysisApi } from '@/api/analysis'
import { datasetApi } from '@/api/dataset'
import { storage } from '@/utils/storage'

const TYPE_TABS = [
	{ key: 'all', label: '全部' },
	{ key: 'distribution', label: '分布' },
	{ key: 'correlation', label: '相关' },
	{ key: 'group_difference', label: '组间差异' },
	{ key: 'association', label: '分类关联' },
	{ key: 'missing', label: '缺失' }
]
const TYPE_LABELS = {
	distribution: '分布形态',
	correlation: '相关关系',
	group_difference: '组间差异',
	association: '分类关联',
	missing: '缺失模式'
}
const METRIC_LABELS = {
	n: '样本量', mean: '均值', median: '中位数', std: '标准差', skew: '偏度', kurtosis: '峰度',
	min: '最小', max: '最大', r: '相关系数 r', p: 'P 值', statistic: '统计量', statisticName: '检验方法',
	groups: '组别', medians: '各组中位数', groupColumn: '分组列', valueColumn: '指标列',
	columnA: '列 A', columnB: '列 B', chi2: '卡方值', cramersV: "Cramér's V", dof: '自由度',
	lowExpectedCells: '低期望格数', missingRate: '缺失率', missingCount: '缺失数', total: '总数',
	uniqueCount: '唯一值', recentCount: '近年次数', earlyCount: '早期次数', growth: '增长倍数', firstYear: '首现年份'
}

const loading = ref(true)
const error = ref('')
const pythonOnline = ref(false)
const result = ref(null)
const activeType = ref('all')
const datasetName = ref('')
const aiLoading = ref(false)
const aiText = ref('')
const aiError = ref('')

let cloudId = ''
let pyId = ''

const profile = computed(() => result.value?.profile || {})
const filteredPatterns = computed(() => {
	const list = result.value?.patterns || []
	return activeType.value === 'all' ? list : list.filter((p) => p.type === activeType.value)
})

function typeLabel(t) {
	return TYPE_LABELS[t] || t
}
function iconOf(t) {
	return { distribution: 'activity', correlation: 'target', group_difference: 'sigma', association: 'layers', missing: 'alert' }[t] || 'chart'
}
function colorOf(level) {
	return level === 'danger' ? '#d96557' : level === 'warning' ? '#d9932b' : '#1d9c8c'
}
function fmtNum(x) {
	if (x === 0) return '0'
	if (typeof x === 'number' && Math.abs(x) < 0.0001) return '<0.0001'
	return String(x)
}
function fmtVal(v) {
	if (v === null || v === undefined) return '—'
	if (typeof v === 'boolean') return v ? '是' : '否'
	if (Array.isArray(v)) return v.map((x) => (typeof x === 'number' ? fmtNum(x) : String(x))).join('、')
	if (typeof v === 'number') return fmtNum(v)
	return String(v)
}
function metricList(p) {
	const m = p.metrics || {}
	return Object.keys(m)
		.map((k) => {
			let v = m[k]
			if (k === 'p' && v === 0) v = '<0.0001'
			return { label: METRIC_LABELS[k] || k, value: fmtVal(v) }
		})
		.filter((x) => x.value !== '—' && x.value !== '')
}

async function loadPatterns() {
	loading.value = true
	error.value = ''
	try {
		const res = await pythonApi.patterns({ datasetId: pyId })
		result.value = res
		if (!datasetName.value && cloudId) {
			try {
				const d = await datasetApi.getDetail(cloudId)
				datasetName.value = d?.name || ''
			} catch (e) {}
		}
	} catch (e) {
		error.value = e?.message || '规律计算失败，请确认 Python 服务已启动且该数据集仍在本地。'
	} finally {
		loading.value = false
	}
}

async function askAi() {
	if (aiLoading.value) return
	aiLoading.value = true
	aiError.value = ''
	aiText.value = ''
	try {
		const res = await analysisApi.explainPatterns({
			datasetId: cloudId || pyId,
			fileName: datasetName.value,
			profile: result.value.profile,
			patterns: result.value.patterns,
			summary: result.value.summary
		})
		aiText.value = res.aiExplanation || ''
	} catch (e) {
		aiError.value = e?.message || 'AI 解读失败（可能未配置 DeepSeek Key），客观规律仍可正常查看。'
	} finally {
		aiLoading.value = false
	}
}

onLoad(async (options) => {
	cloudId = options.id || ''
	pyId = options.pyId || ''
	if (options.name) datasetName.value = decodeURIComponent(options.name)
	try {
		const h = await pythonApi.health()
		pythonOnline.value = h?.status === 'ok'
	} catch (e) {
		pythonOnline.value = false
	}
	if (!pyId) {
		const last = storage.get('last_py_dataset', '')
		if (last) pyId = last
	}
	if (!pyId) {
		loading.value = false
		error.value = '未找到关联的本地统计数据集。请先在“数据项目”中上传 CSV/Excel（会同时启动本地 Python 解析），再从该数据集卡片进入“规律洞察”。'
		return
	}
	await loadPatterns()
})
</script>

<style lang="scss" scoped>
.engine-card { display: flex; align-items: flex-start; }
.engine-card.is-ok { background: #f0faf5; }
.engine-card.is-off { background: #fdf8ee; }
.engine-text { flex: 1; font-size: 23rpx; color: #556763; line-height: 1.6; margin-left: 12rpx; }
.loading-box { display: flex; flex-direction: column; align-items: center; padding: 70rpx 30rpx; }
.loading-text { font-size: 26rpx; color: #5a706a; margin-top: 20rpx; }
.title-sub { font-size: 22rpx; color: #8fa09c; font-weight: 400; margin-left: 10rpx; }
.profile-grid { display: flex; flex-wrap: wrap; }
.pf-item { width: 33.33%; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; padding: 16rpx 0; }
.pf-num { font-size: 40rpx; font-weight: 700; color: #1e2d2a; font-variant-numeric: tabular-nums; }
.pf-num--teal { color: #147a6e; }
.pf-num--blue { color: #4a90c2; }
.pf-num--warn { color: #d9932b; }
.pf-label { font-size: 20rpx; color: #8fa09c; margin-top: 6rpx; }
.type-line { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 14rpx; padding-top: 16rpx; border-top: 1rpx solid #f0f5f3; }
.balance-box { margin-top: 18rpx; padding-top: 16rpx; border-top: 1rpx solid #f0f5f3; }
.balance-title { display: block; font-size: 23rpx; font-weight: 600; color: #3a4d49; margin-bottom: 12rpx; }
.balance-row { display: flex; align-items: center; padding: 10rpx 0; }
.balance-name { width: 180rpx; font-size: 23rpx; color: #1e2d2a; font-weight: 600; flex-shrink: 0; }
.balance-meta { flex: 1; min-width: 0; font-size: 20rpx; color: #8fa09c; margin: 0 12rpx; }
.summary-card { background: linear-gradient(135deg, #f0faf7, #f7fbfa); }
.summary-text { display: block; font-size: 25rpx; color: #3a4d49; line-height: 1.9; }
.count-chips { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 16rpx; }
.count-chip { font-size: 20rpx; color: #147a6e; background: #e3f5f1; border-radius: 999rpx; padding: 4rpx 16rpx; }
.type-tabs { white-space: nowrap; margin-bottom: 18rpx; }
.type-tab { display: inline-flex; align-items: center; height: 62rpx; padding: 0 24rpx; margin-right: 12rpx; border-radius: 999rpx; background: #f6f9f8; border: 1rpx solid #e0eae7; font-size: 23rpx; color: #556763; }
.type-tab.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; font-weight: 600; }
.tab-count { font-size: 19rpx; margin-left: 8rpx; opacity: .8; }
.no-pattern { font-size: 23rpx; color: #8fa09c; text-align: center; padding: 30rpx 0; }
.pattern-card { border: 1rpx solid #e8efec; border-left: 6rpx solid #2fb8a6; border-radius: 14rpx; padding: 20rpx 22rpx; margin-bottom: 16rpx; background: #fff; }
.pattern-card.lv-warning { border-left-color: #d9932b; }
.pattern-card.lv-danger { border-left-color: #d96557; }
.p-head { display: flex; align-items: flex-start; }
.p-icon { width: 48rpx; height: 48rpx; border-radius: 12rpx; background: #f4f8f7; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.p-title-wrap { flex: 1; min-width: 0; margin-left: 14rpx; }
.p-title { display: block; font-size: 26rpx; font-weight: 600; color: #1e2d2a; line-height: 1.5; }
.p-type { display: inline-block; font-size: 19rpx; color: #8fa09c; margin-top: 6rpx; }
.p-detail { display: block; font-size: 23rpx; color: #556763; line-height: 1.75; margin-top: 12rpx; }
.p-metrics { display: flex; flex-wrap: wrap; gap: 10rpx 22rpx; margin-top: 14rpx; padding-top: 12rpx; border-top: 1rpx dashed #eef3f1; }
.metric-item { display: flex; align-items: baseline; }
.m-k { font-size: 20rpx; color: #93a5b5; margin-right: 8rpx; }
.m-v { font-size: 21rpx; color: #3a4d49; font-weight: 600; font-variant-numeric: tabular-nums; }
.ai-card { background: linear-gradient(135deg, #fbfdfc, #f2f9f7); }
.ai-head { display: flex; align-items: center; justify-content: space-between; }
.ai-title-wrap { display: flex; align-items: center; }
.ai-title { font-size: 29rpx; font-weight: 700; color: #1e2d2a; margin-left: 10rpx; }
.ai-btn { font-size: 23rpx; color: #fff; background: #2fb8a6; border-radius: 999rpx; padding: 10rpx 26rpx; }
.ai-loading { display: flex; align-items: center; gap: 14rpx; margin-top: 20rpx; font-size: 23rpx; color: #5a706a; }
.ai-error { display: flex; align-items: flex-start; margin-top: 16rpx; }
.ai-error-text { flex: 1; font-size: 23rpx; color: #9a7b35; line-height: 1.7; margin-left: 10rpx; }
.ai-body { margin-top: 18rpx; font-size: 25rpx; color: #3a4d49; line-height: 1.95; white-space: pre-wrap; }
.ai-hint { display: block; margin-top: 16rpx; font-size: 21rpx; color: #a7b5b1; line-height: 1.7; }
.disclaimer { font-size: 20rpx; color: #a7b5b1; line-height: 1.7; padding: 4rpx 12rpx 20rpx; }
</style>
