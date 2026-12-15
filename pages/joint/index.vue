<template>
	<mr-layout title="文献 × 数据 联合分析" subtitle="把论文研究设计与你的实验数据做匹配、方法适用性判断与分析路径推荐">
		<!-- 选择 -->
		<view class="mr-card">
			<view class="mr-section-title">选择分析对象</view>

			<view class="pick-block">
				<text class="pick-label">① 参考论文（已解析）</text>
				<picker mode="selector" :range="literatures" range-key="title" @change="onLitPick">
					<view class="picker-box" :class="{ 'is-placeholder': !literatureId }">
						<text class="picker-text mr-ellipsis">{{ selectedLitTitle || '请选择一篇已解析文献' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>
			</view>

			<view class="pick-block">
				<text class="pick-label">② 我的数据集</text>
				<picker mode="selector" :range="datasets" range-key="name" @change="onDsPick">
					<view class="picker-box" :class="{ 'is-placeholder': !datasetId }">
						<text class="picker-text mr-ellipsis">{{ selectedDsName || '请选择一个数据项目' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>
			</view>

			<view class="joint-tip">
				<mr-icon name="info" :size="15" color="#6fa8c9" />
				<text>联合分析由 AI 基于论文结构化信息与数据字段/质量报告生成，会明确区分论文事实、数据事实与 AI 建议，不会编造数据中不存在的字段或结果。</text>
			</view>

			<view class="mr-btn mr-btn-primary run-btn" :class="{ 'is-disabled': running || !literatureId || !datasetId }" @click="run">
				<mr-icon v-if="running" name="refresh" :size="18" color="#fff" />
				<text>{{ running ? 'AI 联合分析中…' : '开始联合分析' }}</text>
			</view>
		</view>

		<!-- 结果 -->
		<template v-if="result">
			<view v-if="overview" class="mr-card">
				<view class="mr-section-title">总体判断</view>
				<text class="overview-text">{{ overview }}</text>
			</view>

			<view v-for="block in blocks" :key="block.key" class="mr-card">
				<view class="mr-section-title">{{ block.title }}</view>
				<!-- 字符串 -->
				<text v-if="block.type === 'text'" class="block-text">{{ block.value }}</text>
				<!-- 字符串列表 -->
				<view v-else-if="block.type === 'list'" class="bullet-list">
					<view v-for="(item, i) in block.value" :key="i" class="bullet-item">
						<text class="bullet-dot">•</text>
						<text class="bullet-text">{{ item }}</text>
					</view>
				</view>
				<!-- 对象数组卡片 -->
				<view v-else-if="block.type === 'cards'">
					<view v-for="(item, i) in block.value" :key="i" class="joint-card">
						<view v-for="(row, j) in objectRows(item)" :key="j" class="jc-row">
							<text class="jc-k">{{ row.label }}</text>
							<view class="jc-v">
								<text v-if="row.isList" class="jc-list">
									<text v-for="(x, k) in row.value" :key="k" class="jc-list-item">· {{ x }}</text>
								</text>
								<text v-else :class="row.toneClass">{{ row.value }}</text>
							</view>
						</view>
					</view>
				</view>
				<!-- 通用对象 -->
				<view v-else-if="block.type === 'object'">
					<view v-for="(row, i) in objectRows(block.value)" :key="i" class="jc-row">
						<text class="jc-k">{{ row.label }}</text>
						<text class="jc-v">{{ row.value }}</text>
					</view>
				</view>
			</view>

			<view class="mr-card result-actions">
				<view class="mr-btn mr-btn-outline" @click="askAssistant">
					<mr-icon name="chat" :size="17" color="#1d9c8c" />
					<text style="margin-left:8rpx">就该结果继续问 AI 助手</text>
				</view>
			</view>
		</template>

		<mr-empty
			v-else-if="!running"
			icon="merge"
			title="还没有联合分析"
			desc="选择一篇已解析的论文和一个数据集，AI 将帮你判断论文方法能否复用到你的数据上。"
		/>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { literatureApi } from '@/api/literature'
import { datasetApi } from '@/api/dataset'
import { analysisApi } from '@/api/analysis'

const literatures = ref([])
const datasets = ref([])
const literatureId = ref('')
const datasetId = ref('')
const running = ref(false)
const result = ref(null)

const selectedLitTitle = computed(() => literatures.value.find((l) => l._id === literatureId.value)?.title || '')
const selectedDsName = computed(() => datasets.value.find((d) => d._id === datasetId.value)?.name || '')

const FIELD_MAP = {
	overview: { title: '总体判断', keys: ['summary', 'overview', 'conclusion', 'overall', '整体判断', '总体结论', '总体评价'] },
	matches: { title: '指标与变量匹配', keys: ['variableMatches', 'matches', 'indicatorMatches', 'fieldMatches', '变量匹配', '指标匹配'] },
	suitability: { title: '统计方法适用性', keys: ['methodSuitability', 'suitability', 'methodFit', '适用性', '方法适用性'] },
	steps: { title: '推荐分析步骤', keys: ['recommendedSteps', 'steps', 'analysisSteps', 'recommendation', '推荐步骤', '分析步骤'] },
	questions: { title: '需要向你确认的问题', keys: ['questionsToConfirm', 'questions', 'openQuestions', '待确认问题', '待确认'] }
}

const overview = computed(() => {
	const v = pickValue(FIELD_MAP.overview.keys)
	return typeof v === 'string' ? v : ''
})

const blocks = computed(() => {
	if (!result.value) return []
	const out = []
	Object.entries(FIELD_MAP).forEach(([key, cfg]) => {
		if (key === 'overview') return
		const v = pickValue(cfg.keys)
		if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return
		out.push({ key, title: cfg.title, ...classify(v) })
	})
	// 兜底：未被识别的剩余字段
	const known = new Set(Object.values(FIELD_MAP).flatMap((c) => c.keys))
	Object.entries(result.value).forEach(([k, v]) => {
		if (known.has(k) || k === 'resultId' || v === null || v === undefined || v === '') return
		if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return
		out.push({ key: 'extra_' + k, title: prettify(k), ...classify(v) })
	})
	return out
})

function pickValue(keys) {
	if (!result.value) return undefined
	for (const k of keys) {
		if (result.value[k] !== undefined && result.value[k] !== null && result.value[k] !== '') return result.value[k]
	}
	return undefined
}
function classify(v) {
	if (typeof v === 'string') return { type: 'text', value: v }
	if (Array.isArray(v)) {
		if (!v.length) return { type: 'text', value: '' }
		if (v.every((x) => ['string', 'number'].includes(typeof x))) return { type: 'list', value: v.map(String) }
		return { type: 'cards', value: v }
	}
	if (typeof v === 'object') return { type: 'object', value: v }
	return { type: 'text', value: String(v) }
}
function objectRows(obj) {
	const LABELS = {
		indicator: '论文指标', field: '数据字段', variable: '变量', matchLevel: '匹配程度', match: '匹配程度',
		level: '程度', evidence: '依据', reason: '理由', basis: '依据', method: '方法',
		applicable: '是否适用', suitable: '是否适用', suitability: '适用性', note: '说明',
		step: '步骤', action: '操作', description: '说明', question: '问题', detail: '详情',
		statMethod: '统计方法', sampleSize: '样本量', assumption: '前提条件', recommendation: '建议'
	}
	return Object.entries(obj)
		.filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))
		.map(([k, v]) => {
			const isList = Array.isArray(v)
			let toneClass = ''
			const s = String(v)
			if (/完全匹配|适用|满足|是|high|yes|complete/i.test(s)) toneClass = 'tone-good'
			else if (/部分|部分匹配|谨慎|中等|partial|medium/i.test(s)) toneClass = 'tone-warn'
			else if (/未匹配|不适用|不满足|否|no|none|missing/i.test(s)) toneClass = 'tone-bad'
			return { key: k, label: LABELS[k] || prettify(k), value: isList ? v.map(String) : (typeof v === 'object' ? JSON.stringify(v) : String(v)), isList, toneClass }
		})
}
function prettify(k) {
	return String(k).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/[_-]/g, ' ')
}

function onLitPick(e) {
	literatureId.value = literatures.value[e.detail.value]?._id || ''
}
function onDsPick(e) {
	datasetId.value = datasets.value[e.detail.value]?._id || ''
}

async function run() {
	if (running.value || !literatureId.value || !datasetId.value) return
	running.value = true
	result.value = null
	try {
		const res = await analysisApi.jointAnalyze({ literatureId: literatureId.value, datasetId: datasetId.value })
		result.value = res
		uni.pageScrollTo({ scrollTop: 9999, duration: 300 })
	} catch (e) {
		uni.showModal({ title: '联合分析失败', content: e.message || '请确认文献已完成解析、数据集已导入，且已配置 AI Key。', showCancel: false })
	} finally {
		running.value = false
	}
}
function askAssistant() {
	uni.navigateTo({ url: `/pages/assistant/chat?literatureId=${literatureId.value}&datasetId=${datasetId.value}` })
}

onLoad(async (options) => {
	try {
		const [litRes, dsRes] = await Promise.all([
			literatureApi.list({ page: 1, pageSize: 100 }),
			datasetApi.list({ page: 1, pageSize: 100 })
		])
		literatures.value = litRes?.list || litRes?.data || (Array.isArray(litRes) ? litRes : [])
		datasets.value = dsRes?.list || dsRes?.data || (Array.isArray(dsRes) ? dsRes : [])
	} catch (e) {}
	if (options.literatureId) literatureId.value = options.literatureId
	if (options.datasetId) datasetId.value = options.datasetId
})
</script>

<style lang="scss" scoped>
.pick-block { margin-bottom: 22rpx; }
.pick-label { display: block; font-size: 24rpx; color: #3a4d49; margin-bottom: 12rpx; }
.picker-box { display: flex; align-items: center; justify-content: space-between; min-height: 84rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; }
.picker-box.is-placeholder { color: #a7b5b1; }
.picker-text { flex: 1; min-width: 0; font-size: 25rpx; color: #1e2d2a; margin-right: 14rpx; }
.joint-tip { display: flex; align-items: flex-start; gap: 10rpx; background: #eef5fa; border-radius: 12rpx; padding: 16rpx 20rpx; font-size: 21rpx; color: #3a6b8c; line-height: 1.6; margin-bottom: 24rpx; }
.run-btn { width: 100%; height: 92rpx; font-size: 29rpx; }
.run-btn.is-disabled { opacity: .5; }
.overview-text { display: block; font-size: 26rpx; color: #2c3e3a; line-height: 1.9; background: #f8fbfa; border-radius: 14rpx; padding: 22rpx 24rpx; }
.block-text { display: block; font-size: 25rpx; color: #41544f; line-height: 1.85; white-space: pre-wrap; }
.bullet-list { display: flex; flex-direction: column; }
.bullet-item { display: flex; align-items: flex-start; padding: 10rpx 0; }
.bullet-dot { color: #2fb8a6; margin-right: 14rpx; line-height: 1.7; }
.bullet-text { flex: 1; font-size: 25rpx; color: #41544f; line-height: 1.75; }
.joint-card { background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 14rpx; padding: 18rpx 22rpx; margin-bottom: 14rpx; }
.joint-card:last-child { margin-bottom: 0; }
.jc-row { display: flex; padding: 8rpx 0; }
.jc-k { width: 180rpx; flex-shrink: 0; font-size: 22rpx; color: #8fa09c; line-height: 1.6; }
.jc-v { flex: 1; min-width: 0; font-size: 24rpx; color: #1e2d2a; line-height: 1.65; }
.jc-list { display: flex; flex-direction: column; }
.jc-list-item { font-size: 23rpx; color: #41544f; line-height: 1.7; }
.tone-good { color: #2c7a57; font-weight: 600; }
.tone-warn { color: #b07a1e; font-weight: 600; }
.tone-bad { color: #c0503f; font-weight: 600; }
.result-actions { display: flex; }
.result-actions .mr-btn { flex: 1; }
</style>
