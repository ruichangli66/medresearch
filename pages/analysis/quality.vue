<template>
	<mr-layout title="数据质量检查" subtitle="字段画像、缺失与异常、质量评分（真实计算）">
		<view v-if="loading" class="mr-card">
			<view class="mr-skeleton" style="height:120rpx;width:100%;margin-bottom:20rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:90%;margin-bottom:12rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:75%" />
		</view>

		<template v-else-if="dataset">
			<!-- 总览 -->
			<view class="mr-card score-card">
				<view class="score-ring" :class="scoreClass(quality.score)">
					<text class="ring-num">{{ quality.score ?? '—' }}</text>
					<text class="ring-label">质量分</text>
				</view>
				<view class="score-info">
					<text class="score-name">{{ dataset.name }}</text>
					<text class="score-meta">{{ dataset.row_count || 0 }} 行 × {{ dataset.column_count || 0 }} 列</text>
					<view class="score-tags">
						<text class="mr-tag" :class="pythonOnline ? '' : 'mr-tag--warn'">
							{{ pythonOnline ? '本地 Python 引擎' : '云端引擎（Python 未启动）' }}
						</text>
						<text v-if="quality.checks?.duplicateRows" class="mr-tag mr-tag--warn">重复行 {{ quality.checks.duplicateRows }}</text>
						<text v-if="quality.checks?.missingCells" class="mr-tag mr-tag--warn">缺失单元格 {{ quality.checks.missingCells }}</text>
					</view>
				</view>
			</view>

			<!-- 问题清单 -->
			<view class="mr-card">
				<view class="mr-section-title">质量问题与建议（{{ quality.issues?.length || 0 }}）</view>
				<view v-if="!quality.issues?.length" class="all-good">
					<mr-icon name="checkCircle" :size="22" color="#3fa97a" />
					<text>未发现明显质量问题，数据可用于统计分析。</text>
				</view>
				<view v-for="(issue, i) in quality.issues" :key="i" class="issue-item" :class="'issue-' + issue.level">
					<mr-icon :name="issue.level === 'danger' ? 'alert' : issue.level === 'warning' ? 'alert' : 'info'" :size="17"
						:color="issue.level === 'danger' ? '#d96557' : issue.level === 'warning' ? '#d9932b' : '#6fa8c9'" />
					<view class="issue-body">
						<text class="issue-msg">{{ issue.message }}</text>
						<text v-if="issue.column" class="issue-col">字段：{{ issue.column }}</text>
					</view>
				</view>
			</view>

			<!-- 字段画像 -->
			<view class="mr-card">
				<view class="mr-section-title">字段画像（{{ columns.length }}）</view>
				<view v-for="col in columns" :key="col.name" class="col-card">
					<view class="col-head">
						<text class="col-name">{{ col.name }}</text>
						<text class="mr-tag" :class="col.type === 'numeric' ? '' : 'mr-tag--blue'">{{ typeLabel(col.type) }}</text>
						<text class="col-missing" :class="{ 'is-warn': col.missing_rate >= 0.2 }">
							缺失 {{ (col.missing_rate * 100).toFixed(1) }}%
						</text>
					</view>
					<view v-if="col.type === 'numeric'" class="col-stats">
						<view class="cs-item"><text class="cs-k">均值</text><text class="cs-v">{{ fmt(col.mean) }}</text></view>
						<view class="cs-item"><text class="cs-k">标准差</text><text class="cs-v">{{ fmt(col.std) }}</text></view>
						<view class="cs-item"><text class="cs-k">中位数</text><text class="cs-v">{{ fmt(col.median) }}</text></view>
						<view class="cs-item"><text class="cs-k">Q1~Q3</text><text class="cs-v">{{ fmt(col.q1) }}~{{ fmt(col.q3) }}</text></view>
						<view class="cs-item"><text class="cs-k">最小</text><text class="cs-v">{{ fmt(col.min) }}</text></view>
						<view class="cs-item"><text class="cs-k">最大</text><text class="cs-v">{{ fmt(col.max) }}</text></view>
					</view>
					<view v-else-if="col.top_values?.length" class="col-top">
						<text v-for="tv in col.top_values.slice(0, 5)" :key="tv.value" class="top-chip">
							{{ tv.value }} · {{ tv.count }}（{{ (tv.rate * 100).toFixed(0) }}%）
						</text>
					</view>
					<view v-else class="col-top"><text class="col-unique">唯一值 {{ col.unique_count }} 个</text></view>
				</view>
			</view>

			<!-- 下一步 -->
			<view class="next-actions">
				<view class="mr-btn mr-btn-ghost" @click="goDescriptive"><mr-icon name="activity" :size="17" color="#1d9c8c" /><text style="margin-left:8rpx">描述统计</text></view>
				<view class="mr-btn mr-btn-primary" @click="goInferential"><mr-icon name="sigma" :size="17" color="#fff" /><text style="margin-left:8rpx">推断统计</text></view>
				<view class="mr-btn mr-btn-outline" @click="goCharts"><mr-icon name="chart" :size="17" color="#556763" /><text style="margin-left:8rpx">可视化</text></view>
				<view class="mr-btn mr-btn-outline" @click="goPatterns"><mr-icon name="target" :size="17" color="#1d9c8c" /><text style="margin-left:8rpx">规律洞察</text></view>
			</view>
		</template>

		<mr-empty v-else icon="database" title="未找到数据集" desc="它可能已被删除。" action-text="返回数据项目" @action="goList" />
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { datasetApi } from '@/api/dataset'
import { pythonApi } from '@/api/python'

const dataset = ref(null)
const quality = ref({})
const columns = ref([])
const loading = ref(true)
const pythonOnline = ref(false)
let cloudId = ''
let pyId = ''

function typeLabel(t) {
	return { numeric: '数值', categorical: '分类', boolean: '布尔', date: '日期', text: '文本' }[t] || t
}
function fmt(v) {
	if (v === null || v === undefined || v === '') return '—'
	const n = Number(v)
	return Number.isNaN(n) ? String(v) : n.toFixed(3).replace(/\.?0+$/, '')
}
function scoreClass(s) {
	if (s == null) return 'score-none'
	if (s >= 85) return 'score-good'
	if (s >= 60) return 'score-mid'
	return 'score-bad'
}

async function load() {
	loading.value = true
	try {
		const detail = await datasetApi.getDetail(cloudId)
		dataset.value = detail
		quality.value = detail?.quality_report || {}
		columns.value = detail?.columns || []

		// 优先用本地 Python 引擎的实时质量报告（更细）
		if (pyId) {
			try {
				const health = await pythonApi.health()
				pythonOnline.value = health?.status === 'ok'
				if (pythonOnline.value) {
					const q = await pythonApi.quality(pyId)
					if (q?.quality) {
						quality.value = q.quality
						columns.value = q.quality.columns || columns.value
					}
				}
			} catch (e) {
				pythonOnline.value = false
			}
		}
	} catch (e) {
		dataset.value = null
	} finally {
		loading.value = false
	}
}

function goDescriptive() {
	uni.navigateTo({ url: `/pages/analysis/descriptive?id=${cloudId}&pyId=${pyId}` })
}
function goInferential() {
	uni.navigateTo({ url: `/pages/analysis/inferential?id=${cloudId}&pyId=${pyId}` })
}
function goCharts() {
	uni.navigateTo({ url: `/pages/analysis/charts?id=${cloudId}&pyId=${pyId}` })
}
function goPatterns() {
	uni.navigateTo({ url: `/pages/analysis/patterns?id=${cloudId}&pyId=${pyId}` })
}
function goList() {
	uni.redirectTo({ url: '/pages/analysis/list' })
}

onLoad((options) => {
	cloudId = options.id || ''
	pyId = options.pyId || ''
	if (cloudId) load()
	else loading.value = false
})
</script>

<style lang="scss" scoped>
.score-card { display: flex; align-items: center; }
.score-ring { width: 160rpx; height: 160rpx; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; background: #f1f6f4; }
.ring-num { font-size: 52rpx; font-weight: 700; line-height: 1; }
.ring-label { font-size: 20rpx; color: #8fa09c; margin-top: 6rpx; }
.score-good { background: #e6f5ee; .ring-num { color: #3fa97a; } }
.score-mid { background: #fbf2e1; .ring-num { color: #d9932b; } }
.score-bad { background: #fbeae7; .ring-num { color: #d96557; } }
.score-none .ring-num { color: #a7b5b1; }
.score-info { flex: 1; min-width: 0; margin-left: 28rpx; }
.score-name { display: block; font-size: 32rpx; font-weight: 700; color: #1e2d2a; }
.score-meta { display: block; font-size: 23rpx; color: #8fa09c; margin: 8rpx 0 14rpx; }
.score-tags { display: flex; flex-wrap: wrap; }
.all-good { display: flex; align-items: center; gap: 12rpx; font-size: 25rpx; color: #3fa97a; padding: 12rpx 0; }
.issue-item { display: flex; align-items: flex-start; padding: 18rpx 0; border-bottom: 1rpx solid #f0f5f3; }
.issue-item:last-child { border-bottom: none; }
.issue-body { flex: 1; margin-left: 14rpx; }
.issue-msg { display: block; font-size: 24rpx; color: #556763; line-height: 1.6; }
.issue-col { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 6rpx; }
.col-card { background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 16rpx; padding: 22rpx 24rpx; margin-bottom: 14rpx; }
.col-head { display: flex; align-items: center; }
.col-name { font-size: 27rpx; font-weight: 600; color: #1e2d2a; margin-right: 14rpx; }
.col-missing { margin-left: auto; font-size: 21rpx; color: #8fa09c; }
.col-missing.is-warn { color: #d9932b; font-weight: 600; }
.col-stats { display: flex; flex-wrap: wrap; gap: 14rpx 28rpx; margin-top: 16rpx; }
.cs-item { display: flex; flex-direction: column; }
.cs-k { font-size: 20rpx; color: #8fa09c; }
.cs-v { font-size: 25rpx; color: #1e2d2a; font-weight: 500; margin-top: 2rpx; font-variant-numeric: tabular-nums; }
.col-top { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 14rpx; }
.top-chip { font-size: 21rpx; color: #4a6b64; background: #eef6f3; border-radius: 8rpx; padding: 6rpx 14rpx; }
.col-unique { font-size: 22rpx; color: #8fa09c; }
.next-actions { display: flex; flex-wrap: wrap; gap: 18rpx; }
.next-actions .mr-btn { flex: 1 1 calc(50% - 9rpx); }
</style>
