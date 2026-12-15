<template>
	<mr-layout title="数据项目" subtitle="上传实验数据，完成质量检查、描述与推断统计">
		<!-- 概览 -->
		<view class="overview">
			<view class="ov-card">
				<text class="ov-num">{{ list.length }}</text>
				<text class="ov-label">数据集</text>
			</view>
			<view class="ov-card">
				<text class="ov-num">{{ totalRows }}</text>
				<text class="ov-label">总记录行</text>
			</view>
			<view class="ov-card">
				<text class="ov-num" :class="avgScoreClass">{{ avgScore }}</text>
				<text class="ov-label">平均质量分</text>
			</view>
		</view>

		<!-- 引擎提示 -->
		<view class="mr-card engine-tip" @click="goSettings">
			<mr-icon name="server" :size="18" color="#1d9c8c" />
			<text class="engine-tip-text">统计主引擎为本地 Python 服务（127.0.0.1:8765），未启动时可使用云端内置引擎完成基础检验。</text>
			<mr-icon name="chevronRight" :size="16" color="#8fa09c" />
		</view>

		<view v-if="loading && !list.length" class="mr-card">
			<view v-for="i in 3" :key="i" class="skeleton-row">
				<view class="mr-skeleton" style="height:30rpx;width:55%;margin-bottom:16rpx" />
				<view class="mr-skeleton" style="height:22rpx;width:90%" />
			</view>
		</view>

		<mr-empty
			v-else-if="!list.length"
			icon="database"
			title="还没有数据项目"
			desc="上传 CSV / Excel 实验数据，平台会自动识别字段类型、检查数据质量，并提供真实的统计检验与图表。"
			action-text="上传科研数据"
			@action="goUpload"
		/>

		<view v-else>
			<view v-for="ds in list" :key="ds._id" class="mr-card ds-card">
				<view class="ds-head" @click="goQuality(ds)">
					<view class="ds-icon">
						<mr-icon name="table" :size="22" color="#fff" />
					</view>
					<view class="ds-main">
						<text class="ds-name mr-ellipsis">{{ ds.name }}</text>
						<text class="ds-meta">{{ ds.row_count || 0 }} 行 × {{ ds.column_count || 0 }} 列 · {{ formatRelative(ds.created_at) }}</text>
					</view>
					<view class="ds-score" :class="scoreClass(ds.quality_report?.score)">
						<text class="score-num">{{ ds.quality_report?.score ?? '—' }}</text>
						<text class="score-label">质量分</text>
					</view>
				</view>

				<view v-if="ds.columns?.length" class="ds-fields">
					<text v-for="c in ds.columns.slice(0, 6)" :key="c.name" class="mr-tag" :class="fieldTagClass(c.type)">
						{{ c.name }} · {{ typeLabel(c.type) }}
					</text>
					<text v-if="ds.columns.length > 6" class="mr-tag mr-tag--gray">+{{ ds.columns.length - 6 }}</text>
				</view>

				<view v-if="ds.status === 'failed'" class="ds-error">{{ ds.error_message || '导入失败' }}</view>

				<view class="ds-actions">
					<view class="ds-action" @click="goQuality(ds)">
						<mr-icon name="shieldCheck" :size="16" color="#1d9c8c" /><text>质量</text>
					</view>
					<view class="ds-action" @click="goDescriptive(ds)">
						<mr-icon name="activity" :size="16" color="#4a90c2" /><text>描述统计</text>
					</view>
					<view class="ds-action" @click="goInferential(ds)">
						<mr-icon name="sigma" :size="16" color="#8e7cc3" /><text>推断统计</text>
					</view>
					<view class="ds-action" @click="goCharts(ds)">
						<mr-icon name="chart" :size="16" color="#d9932b" /><text>可视化</text>
					</view>
					<view class="ds-action" @click="goPatterns(ds)">
						<mr-icon name="target" :size="16" color="#3fa97a" /><text>规律洞察</text>
					</view>
					<view class="ds-action ds-action--danger" @click="remove(ds)">
						<mr-icon name="trash" :size="16" color="#d96557" /><text>删除</text>
					</view>
				</view>
			</view>
		</view>

		<view class="fab" @click="goUpload">
			<mr-icon name="plus" :size="26" color="#fff" :stroke-width="2.4" />
			<text class="fab-text">上传数据</text>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { datasetApi } from '@/api/dataset'
import { storage } from '@/utils/storage'
import { formatRelative } from '@/utils/format'

const list = ref([])
const loading = ref(false)

const totalRows = computed(() => list.value.reduce((s, d) => s + (d.row_count || 0), 0))
const avgScore = computed(() => {
	const scored = list.value.filter((d) => d.quality_report?.score != null)
	if (!scored.length) return '—'
	return Math.round(scored.reduce((s, d) => s + d.quality_report.score, 0) / scored.length)
})
const avgScoreClass = computed(() => scoreClass(avgScore.value === '—' ? null : avgScore.value))

function scoreClass(score) {
	if (score == null) return 'score-none'
	if (score >= 85) return 'score-good'
	if (score >= 60) return 'score-mid'
	return 'score-bad'
}
function fieldTagClass(type) {
	if (type === 'numeric') return ''
	if (type === 'categorical' || type === 'boolean') return 'mr-tag--blue'
	return 'mr-tag--gray'
}
function typeLabel(t) {
	return { numeric: '数值', categorical: '分类', boolean: '布尔', date: '日期', text: '文本' }[t] || t
}

function pyIdOf(ds) {
	const map = storage.get('dataset_py_map', {}) || {}
	return map[ds._id] || ''
}

async function load() {
	loading.value = true
	try {
		const res = await datasetApi.list({ page: 1, pageSize: 50 })
		list.value = res?.list || res?.data || (Array.isArray(res) ? res : [])
	} catch (e) {
		list.value = []
	} finally {
		loading.value = false
	}
}

function goUpload() {
	uni.navigateTo({ url: '/pages/analysis/upload' })
}
function goSettings() {
	uni.navigateTo({ url: '/pages/profile/index' })
}
function goQuality(ds) {
	uni.navigateTo({ url: `/pages/analysis/quality?id=${ds._id}&pyId=${pyIdOf(ds)}` })
}
function goDescriptive(ds) {
	uni.navigateTo({ url: `/pages/analysis/descriptive?id=${ds._id}&pyId=${pyIdOf(ds)}` })
}
function goInferential(ds) {
	uni.navigateTo({ url: `/pages/analysis/inferential?id=${ds._id}&pyId=${pyIdOf(ds)}` })
}
function goCharts(ds) {
	uni.navigateTo({ url: `/pages/analysis/charts?id=${ds._id}&pyId=${pyIdOf(ds)}` })
}
function goPatterns(ds) {
	uni.navigateTo({ url: `/pages/analysis/patterns?id=${ds._id}&pyId=${pyIdOf(ds)}&name=${encodeURIComponent(ds.name || '')}` })
}
async function remove(ds) {
	const ok = await new Promise((resolve) => {
		uni.showModal({ title: '删除数据集', content: `确定删除「${ds.name}」吗？原始文件与解析结果将一并删除。`, success: (r) => resolve(r.confirm) })
	})
	if (!ok) return
	try {
		await datasetApi.remove(ds._id)
		list.value = list.value.filter((d) => d._id !== ds._id)
	} catch (e) {}
}

onShow(load)
</script>

<style lang="scss" scoped>
.overview {
	display: flex;
	gap: 18rpx;
	margin-bottom: 24rpx;
}
.ov-card {
	flex: 1;
	background: #fff;
	border: 1rpx solid #e4eeeb;
	border-radius: 20rpx;
	padding: 26rpx 20rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	box-shadow: 0 4rpx 18rpx rgba(30, 45, 42, 0.05);
}
.ov-num {
	font-size: 44rpx;
	font-weight: 700;
	color: #1d9c8c;
	font-variant-numeric: tabular-nums;
}
.ov-label {
	font-size: 22rpx;
	color: #8fa09c;
	margin-top: 6rpx;
}
.engine-tip {
	display: flex;
	align-items: center;
	padding: 22rpx 26rpx;
	background: #f0faf7;
}
.engine-tip-text {
	flex: 1;
	font-size: 22rpx;
	color: #4a6b64;
	line-height: 1.5;
	margin: 0 12rpx;
}
.skeleton-row {
	padding: 12rpx 0;
}
.ds-card {
	padding: 28rpx;
}
.ds-head {
	display: flex;
	align-items: center;
}
.ds-icon {
	width: 84rpx;
	height: 84rpx;
	border-radius: 20rpx;
	background: #3fa97a;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.ds-main {
	flex: 1;
	min-width: 0;
	margin-left: 20rpx;
}
.ds-name {
	font-size: 30rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.ds-meta {
	display: block;
	font-size: 22rpx;
	color: #8fa09c;
	margin-top: 8rpx;
}
.ds-score {
	width: 96rpx;
	height: 96rpx;
	border-radius: 50%;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	background: #f1f6f4;
}
.score-num {
	font-size: 32rpx;
	font-weight: 700;
	line-height: 1;
}
.score-label {
	font-size: 18rpx;
	color: #8fa09c;
	margin-top: 4rpx;
}
.score-good { background: #e6f5ee; .score-num { color: #3fa97a; } }
.score-mid { background: #fbf2e1; .score-num { color: #d9932b; } }
.score-bad { background: #fbeae7; .score-num { color: #d96557; } }
.score-none .score-num { color: #a7b5b1; }
.ds-fields {
	display: flex;
	flex-wrap: wrap;
	margin-top: 18rpx;
}
.ds-error {
	margin-top: 14rpx;
	font-size: 22rpx;
	color: #d96557;
}
.ds-actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8rpx 28rpx;
	margin-top: 20rpx;
	padding-top: 18rpx;
	border-top: 1rpx solid #f0f5f3;
}
.ds-action {
	display: inline-flex;
	align-items: center;
	font-size: 24rpx;
	color: #1d9c8c;
	padding: 6rpx 0;
}
.ds-action text {
	margin-left: 8rpx;
}
.ds-action--danger {
	color: #d96557;
	margin-left: auto;
}
.fab {
	position: fixed;
	right: 36rpx;
	bottom: calc(140rpx + env(safe-area-inset-bottom));
	height: 92rpx;
	padding: 0 34rpx;
	border-radius: 46rpx;
	background: #2fb8a6;
	color: #fff;
	display: flex;
	align-items: center;
	box-shadow: 0 12rpx 30rpx rgba(29, 156, 140, 0.4);
	z-index: 60;
}
.fab-text {
	font-size: 27rpx;
	font-weight: 600;
	margin-left: 10rpx;
}
@media (min-width: 900px) {
	.fab { bottom: 48px; right: 48px; }
}
</style>
