<template>
	<mr-layout title="文献研究趋势" subtitle="基于我的文献库真实聚合：年度走势、热点关键词、新兴方向与 AI 综述">
		<!-- 加载态 -->
		<view v-if="loading" class="mr-card">
			<view class="loading-box">
				<view class="mr-spinner" />
				<text class="loading-text">正在聚合文献并生成趋势分析…</text>
				<text class="loading-sub">首次若已配置 AI Key，会同时生成综述，可能需要数十秒</text>
			</view>
		</view>

		<!-- 错误态 -->
		<view v-else-if="error" class="mr-card">
			<mr-empty icon="alert" title="趋势分析加载失败" :desc="error" action-text="重新加载" @action="load" />
		</view>

		<!-- 空库 -->
		<mr-empty
			v-else-if="data.empty"
			icon="library"
			title="文献库还是空的"
			desc="上传并解析论文后，这里会自动统计年度发文、热点关键词、研究趋势与新兴方向。"
			action-text="去上传论文"
			@action="goUpload"
		/>

		<template v-else-if="data.total">
			<!-- 概览 -->
			<view class="mr-card overview-card">
				<view class="ov-stats">
					<view class="ov-stat"><text class="ov-num">{{ data.total }}</text><text class="ov-label">文献总数</text></view>
					<view class="ov-stat"><text class="ov-num">{{ data.validYearCount }}</text><text class="ov-label">有年份</text></view>
					<view class="ov-stat"><text class="ov-num">{{ data.keywordCount || 0 }}</text><text class="ov-label">关键词</text></view>
					<view class="ov-stat">
						<text class="ov-num">{{ data.yearRange ? data.yearRange.start + '–' + data.yearRange.end : '—' }}</text>
						<text class="ov-label">年份跨度</text>
					</view>
				</view>
				<view class="ov-note">所有数字均来自你本人文献库的真实聚合，AI 仅在聚合结果上撰写综述，不编造文献或数据。</view>
			</view>

			<!-- 年度发文量 -->
			<view class="mr-card">
				<view class="mr-section-title">年度发文量</view>
				<mr-chart v-if="yearOption" :option="yearOption" height="300px" />
				<view v-else class="no-data">文献缺少可识别的发表年份，无法绘制年度趋势；可在文献详情中补全年份。</view>
			</view>

			<!-- 热点关键词 -->
			<view class="mr-card">
				<view class="mr-section-title">热点关键词 Top {{ topKeywords.length }}</view>
				<mr-chart v-if="keywordOption" :option="keywordOption" height="420px" />
				<view v-else class="no-data">暂无可统计的关键词，可在文献详情点击“重新提取关键词”。</view>
			</view>

			<!-- 关键词年度趋势 -->
			<view class="mr-card">
				<view class="mr-section-title">热门关键词年度演变（Top 8）</view>
				<mr-chart v-if="trendLineOption" :option="trendLineOption" height="380px" />
				<view v-else class="no-data">需要至少 2 个有效年份才能绘制关键词年度演变。</view>
			</view>

			<!-- 新兴关键词 -->
			<view v-if="emergingKeywords.length" class="mr-card">
				<view class="mr-section-title">新兴关键词（近年增长最快）</view>
				<view class="em-grid">
					<view v-for="k in emergingKeywords" :key="k.word" class="em-card">
						<view class="em-head">
							<text class="em-word">{{ k.word }}</text>
							<text v-if="k.growth != null" class="em-growth">×{{ k.growth }}</text>
						</view>
						<text class="em-meta">近年 {{ k.recentCount }} 次 · 早期 {{ k.earlyCount }} 次<text v-if="k.firstYear"> · 首现 {{ k.firstYear }}</text></text>
					</view>
				</view>
			</view>

			<!-- 分类趋势 -->
			<view v-if="categoryOption" class="mr-card">
				<view class="mr-section-title">研究分类年度分布</view>
				<mr-chart :option="categoryOption" height="340px" />
			</view>

			<!-- 热门标签 -->
			<view v-if="data.topTags?.length" class="mr-card">
				<view class="mr-section-title">热门标签</view>
				<view class="tag-chips">
					<view v-for="t in data.topTags" :key="t.name" class="tag-chip">
						<text>#{{ t.name }}</text><text class="tag-count">{{ t.count }}</text>
					</view>
				</view>
			</view>

			<!-- AI 综述 -->
			<view class="mr-card ai-card">
				<view class="ai-head">
					<view class="ai-title-wrap">
						<mr-icon name="sparkles" :size="20" color="#1d9c8c" />
						<text class="ai-title">AI 研究趋势综述</text>
					</view>
					<view class="ai-retry" @click="load">
						<mr-icon name="refresh" :size="14" color="#1d9c8c" />
						<text>重新生成</text>
					</view>
				</view>
				<view v-if="data.aiSummary" class="ai-body">{{ data.aiSummary }}</view>
				<view v-else class="ai-fail">
					<mr-icon name="alert" :size="16" color="#d9932b" />
					<text class="ai-fail-text">{{ data.aiError || 'AI 综述暂不可用（可能未配置 DeepSeek Key），上方聚合图表仍可正常查看。' }}</text>
				</view>
				<text v-if="data.model" class="ai-model">由 {{ data.model }} 基于真实聚合数据生成 · 仅供科研参考</text>
			</view>
		</template>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { knowledgeApi } from '@/api/knowledge'

const PALETTE = ['#2fb8a6', '#4a90c2', '#8e7cc3', '#d9932b', '#d96557', '#3fa97a', '#e8b339', '#6fa8c9']

const loading = ref(true)
const error = ref('')
const data = ref({})

const topKeywords = computed(() => data.value.topKeywords || [])
const emergingKeywords = computed(() => data.value.emergingKeywords || [])

const yearOption = computed(() => {
	const yc = data.value.yearlyCount || []
	if (!yc.length) return null
	return {
		tooltip: { trigger: 'axis' },
		grid: { left: 44, right: 24, top: 28, bottom: 36 },
		xAxis: { type: 'category', data: yc.map((x) => x.year), axisLabel: { color: '#5a706a' } },
		yAxis: { type: 'value', minInterval: 1, axisLabel: { color: '#5a706a' } },
		series: [{
			type: 'bar', data: yc.map((x) => x.count), barMaxWidth: 42,
			itemStyle: { color: '#2fb8a6', borderRadius: [6, 6, 0, 0] },
			label: { show: true, position: 'top', color: '#147a6e', fontSize: 11 }
		}]
	}
})

const keywordOption = computed(() => {
	const kw = topKeywords.value.slice(0, 15)
	if (!kw.length) return null
	const ordered = [...kw].reverse()
	return {
		tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
		grid: { left: 10, right: 44, top: 10, bottom: 10, containLabel: true },
		xAxis: { type: 'value', minInterval: 1, axisLabel: { color: '#5a706a' } },
		yAxis: {
			type: 'category', data: ordered.map((k) => k.word),
			axisLabel: { color: '#3a4d49', width: 130, overflow: 'truncate', fontSize: 11 }
		},
		series: [{
			type: 'bar', data: ordered.map((k) => k.count), barMaxWidth: 18,
			itemStyle: { color: '#1d9c8c', borderRadius: [0, 6, 6, 0] },
			label: { show: true, position: 'right', color: '#5a706a', fontSize: 11 }
		}]
	}
})

const trendLineOption = computed(() => {
	const m = data.value.keywordYearMatrix
	if (!m || !m.years?.length || !m.keywords?.length) return null
	return {
		tooltip: { trigger: 'axis' },
		legend: { type: 'scroll', top: 0, textStyle: { color: '#5a706a', fontSize: 11 } },
		grid: { left: 44, right: 20, top: 44, bottom: 36 },
		color: PALETTE,
		xAxis: { type: 'category', boundaryGap: false, data: m.years, axisLabel: { color: '#5a706a' } },
		yAxis: { type: 'value', minInterval: 1, axisLabel: { color: '#5a706a' } },
		series: m.keywords.map((k) => ({
			name: k.word, type: 'line', smooth: true, data: k.counts,
			symbolSize: 6, lineStyle: { width: 2 }, areaStyle: { opacity: 0.06 }
		}))
	}
})

const categoryOption = computed(() => {
	const cats = data.value.categoryTrend || []
	const years = data.value.yearlyCount || []
	if (!cats.length || !years.length) return null
	return {
		tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
		legend: { type: 'scroll', top: 0, textStyle: { color: '#5a706a', fontSize: 11 } },
		grid: { left: 44, right: 20, top: 44, bottom: 36 },
		color: PALETTE,
		xAxis: { type: 'category', data: years.map((y) => y.year), axisLabel: { color: '#5a706a' } },
		yAxis: { type: 'value', minInterval: 1, axisLabel: { color: '#5a706a' } },
		series: cats.map((c) => ({
			name: c.name, type: 'bar', stack: 'total', data: c.counts, barMaxWidth: 40
		}))
	}
})

async function load() {
	loading.value = true
	error.value = ''
	try {
		data.value = await knowledgeApi.trendAnalysis({ ai: true })
	} catch (e) {
		error.value = e?.message || '请确认已登录且云端服务空间已关联。'
	} finally {
		loading.value = false
	}
}

function goUpload() {
	uni.navigateTo({ url: '/pages/literature/upload' })
}

onShow(load)
</script>

<style lang="scss" scoped>
.loading-box { display: flex; flex-direction: column; align-items: center; padding: 70rpx 30rpx; }
.loading-text { font-size: 27rpx; color: #1e2d2a; margin-top: 22rpx; }
.loading-sub { font-size: 21rpx; color: #a7b5b1; margin-top: 10rpx; text-align: center; line-height: 1.6; }
.overview-card { background: linear-gradient(135deg, #f0faf7, #e7f4f0); }
.ov-stats { display: flex; }
.ov-stat { flex: 1; display: flex; flex-direction: column; align-items: center; }
.ov-num { font-size: 38rpx; font-weight: 700; color: #147a6e; font-variant-numeric: tabular-nums; }
.ov-label { font-size: 20rpx; color: #5a706a; margin-top: 6rpx; }
.ov-note { margin-top: 20rpx; padding-top: 16rpx; border-top: 1rpx dashed #cfe0db; font-size: 20rpx; color: #8fa09c; line-height: 1.6; }
.no-data { padding: 36rpx 20rpx; text-align: center; font-size: 23rpx; color: #8fa09c; line-height: 1.7; }
.em-grid { display: flex; flex-wrap: wrap; gap: 14rpx; }
.em-card { width: calc(50% - 7rpx); box-sizing: border-box; background: #f8fbfa; border: 1rpx solid #e0ece8; border-radius: 14rpx; padding: 18rpx 20rpx; }
.em-head { display: flex; align-items: center; justify-content: space-between; }
.em-word { font-size: 26rpx; font-weight: 600; color: #1e2d2a; }
.em-growth { font-size: 20rpx; font-weight: 700; color: #d96557; background: #fbeae7; border-radius: 8rpx; padding: 2rpx 10rpx; }
.em-meta { display: block; font-size: 20rpx; color: #8fa09c; margin-top: 8rpx; }
.tag-chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.tag-chip { display: inline-flex; align-items: center; height: 56rpx; padding: 0 20rpx; border-radius: 999rpx; background: #f4f7fb; border: 1rpx solid #dde7f0; font-size: 23rpx; color: #4a6b8c; }
.tag-count { font-size: 19rpx; color: #93a5b5; margin-left: 8rpx; }
.ai-card { background: linear-gradient(135deg, #fbfdfc, #f2f9f7); }
.ai-head { display: flex; align-items: center; justify-content: space-between; }
.ai-title-wrap { display: flex; align-items: center; }
.ai-title { font-size: 29rpx; font-weight: 700; color: #1e2d2a; margin-left: 10rpx; }
.ai-retry { display: flex; align-items: center; font-size: 22rpx; color: #1d9c8c; padding: 8rpx 14rpx; border: 1rpx solid #cfe9e2; border-radius: 999rpx; }
.ai-retry text { margin-left: 6rpx; }
.ai-body { margin-top: 18rpx; font-size: 25rpx; color: #3a4d49; line-height: 1.95; white-space: pre-wrap; }
.ai-fail { display: flex; align-items: flex-start; margin-top: 16rpx; }
.ai-fail-text { flex: 1; font-size: 23rpx; color: #9a7b35; line-height: 1.7; margin-left: 10rpx; }
.ai-model { display: block; margin-top: 16rpx; font-size: 19rpx; color: #a7b5b1; }
</style>
