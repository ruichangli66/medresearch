<template>
	<mr-layout title="多文献横向对比" subtitle="研究对象、样本量、指标、模型、统计方法与结论一目了然">
		<!-- 选择文献 -->
		<view class="mr-card">
			<view class="mr-section-title">选择 2–6 篇文献（已选 {{ selected.length }}/6）</view>
			<scroll-view scroll-y class="lit-pick-list">
				<view
					v-for="l in literatures"
					:key="l._id"
					class="lit-pick-item"
					:class="{ 'is-on': selected.includes(l._id), 'is-disabled': !selected.includes(l._id) && selected.length >= 6 }"
					@click="toggle(l._id)"
				>
					<view class="check-box" :class="{ 'is-on': selected.includes(l._id) }">
						<mr-icon v-if="selected.includes(l._id)" name="check" :size="13" color="#fff" />
					</view>
					<view class="lit-pick-main">
						<text class="lit-pick-title mr-ellipsis">{{ l.title }}</text>
						<text class="lit-pick-meta">{{ l.journal || '未填写期刊' }} · {{ l.year || '—' }} · {{ l.parse_status === 'completed' ? '已解析' : '未解析' }}</text>
					</view>
				</view>
				<view v-if="!literatures.length" class="empty-inline">暂无文献，请先上传并完成解析。</view>
			</scroll-view>

			<view class="btn-row">
				<view class="mr-btn mr-btn-primary flex-btn" :class="{ 'is-disabled': loading || selected.length < 2 }" @click="buildTable">
					{{ loading ? '生成对比表…' : '生成对比表' }}
				</view>
				<view class="mr-btn mr-btn-outline flex-btn" :class="{ 'is-disabled': aiLoading || selected.length < 2 }" @click="buildWithAi">
					<mr-icon name="sparkles" :size="16" color="#1d9c8c" />
					<text style="margin-left:6rpx">{{ aiLoading ? 'AI 评述中…' : 'AI 综合评述' }}</text>
				</view>
			</view>
		</view>

		<!-- 对比表 -->
		<view v-if="table" class="mr-card table-card">
			<view class="mr-section-title">结构化对比表</view>
			<scroll-view scroll-x class="table-scroll" :show-scrollbar="false">
				<view class="cmp-table">
					<view class="cmp-row cmp-head">
						<view class="cmp-cell cmp-dim">对比维度</view>
						<view v-for="(r, i) in table.rows" :key="i" class="cmp-cell cmp-lit">
							<text class="cmp-lit-index">文献 {{ i + 1 }}</text>
							<text class="cmp-lit-title">{{ r.title }}</text>
						</view>
					</view>
					<view v-for="col in dimColumns" :key="col.key" class="cmp-row">
						<view class="cmp-cell cmp-dim">{{ col.label }}</view>
						<view v-for="(r, i) in table.rows" :key="i" class="cmp-cell">
							<text class="cmp-cell-text">{{ formatCell(r[col.key]) }}</text>
						</view>
					</view>
				</view>
			</scroll-view>
			<text class="table-note">左右滑动查看更多维度；空白表示该文献未提取到对应信息。</text>
		</view>

		<!-- AI 评述 -->
		<view v-if="commentary" class="mr-card ai-card">
			<view class="ai-head">
				<mr-icon name="sparkles" :size="19" color="#1d9c8c" />
				<text class="ai-title">AI 综合对比评述</text>
			</view>
			<text class="ai-text">{{ commentary }}</text>
			<text v-if="aiModel" class="ai-model">模型：{{ aiModel }}</text>
		</view>

		<mr-empty
			v-else-if="!loading"
			icon="layers"
			title="选择文献开始对比"
			desc="至少选择 2 篇已解析文献，系统会横向对比研究设计、样本量、指标、模型、统计方法与结论。"
		/>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { literatureApi } from '@/api/literature'
import { knowledgeApi } from '@/api/knowledge'

const literatures = ref([])
const selected = ref([])
const table = ref(null)
const commentary = ref('')
const aiModel = ref('')
const loading = ref(false)
const aiLoading = ref(false)

const dimColumns = computed(() => (table.value?.columns || []).filter((c) => c.key !== 'title'))

function toggle(id) {
	const i = selected.value.indexOf(id)
	if (i >= 0) selected.value.splice(i, 1)
	else {
		if (selected.value.length >= 6) {
			uni.showToast({ title: '最多对比 6 篇', icon: 'none' })
			return
		}
		selected.value.push(id)
	}
}

function formatCell(v) {
	if (v === null || v === undefined || v === '') return '—'
	if (Array.isArray(v)) {
		if (!v.length) return '—'
		return v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join('；')
	}
	if (typeof v === 'object') return JSON.stringify(v)
	return String(v)
}

async function buildTable() {
	if (selected.value.length < 2) {
		uni.showToast({ title: '请至少选择 2 篇文献', icon: 'none' })
		return
	}
	loading.value = true
	try {
		table.value = await knowledgeApi.compare(selected.value)
		commentary.value = ''
		uni.pageScrollTo({ scrollTop: 9999, duration: 300 })
	} catch (e) {
		uni.showModal({ title: '对比失败', content: e.message || '请确认所选文献均已完成解析。', showCancel: false })
	} finally {
		loading.value = false
	}
}

async function buildWithAi() {
	if (selected.value.length < 2) {
		uni.showToast({ title: '请至少选择 2 篇文献', icon: 'none' })
		return
	}
	aiLoading.value = true
	try {
		const res = await knowledgeApi.compareWithAi(selected.value)
		if (res.table) table.value = res.table
		commentary.value = res.commentary || ''
		aiModel.value = res.model || ''
		uni.pageScrollTo({ scrollTop: 9999, duration: 300 })
	} catch (e) {
		uni.showModal({ title: 'AI 评述失败', content: e.message || '可能未配置 DeepSeek Key。', showCancel: false })
	} finally {
		aiLoading.value = false
	}
}

onLoad(async () => {
	try {
		const res = await literatureApi.list({ page: 1, pageSize: 100 })
		literatures.value = res?.list || res?.data || (Array.isArray(res) ? res : [])
	} catch (e) {}
})
</script>

<style lang="scss" scoped>
.lit-pick-list { max-height: 520rpx; }
.lit-pick-item { display: flex; align-items: center; padding: 18rpx 12rpx; border-bottom: 1rpx solid #f0f5f3; }
.lit-pick-item.is-disabled { opacity: .45; }
.check-box { width: 40rpx; height: 40rpx; border-radius: 10rpx; border: 2rpx solid #c4d2ce; display: flex; align-items: center; justify-content: center; flex-shrink: 0; margin-right: 16rpx; }
.check-box.is-on { background: #2fb8a6; border-color: #2fb8a6; }
.lit-pick-main { flex: 1; min-width: 0; }
.lit-pick-title { display: block; font-size: 26rpx; color: #1e2d2a; font-weight: 500; }
.lit-pick-meta { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 6rpx; }
.btn-row { display: flex; gap: 16rpx; margin-top: 22rpx; }
.flex-btn { flex: 1; }
.flex-btn.is-disabled { opacity: .5; }
.table-card { padding-bottom: 20rpx; }
.table-scroll { width: 100%; border: 1rpx solid #e4eeeb; border-radius: 14rpx; }
.cmp-table { min-width: 100%; }
.cmp-row { display: flex; border-bottom: 1rpx solid #eef3f2; }
.cmp-row:last-child { border-bottom: none; }
.cmp-head { background: #f1f6f4; }
.cmp-cell { width: 280rpx; flex-shrink: 0; padding: 16rpx 18rpx; border-right: 1rpx solid #eef3f2; box-sizing: border-box; }
.cmp-cell:last-child { border-right: none; }
.cmp-dim { width: 180rpx; background: #f8fbfa; font-size: 22rpx; font-weight: 600; color: #147a6e; position: sticky; left: 0; z-index: 2; }
.cmp-head .cmp-dim { background: #e3f5f1; z-index: 3; }
.cmp-lit { display: flex; flex-direction: column; }
.cmp-lit-index { font-size: 19rpx; color: #1d9c8c; font-weight: 700; }
.cmp-lit-title { font-size: 22rpx; color: #1e2d2a; font-weight: 600; margin-top: 4rpx; line-height: 1.4; }
.cmp-cell-text { font-size: 22rpx; color: #41544f; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }
.table-note { display: block; font-size: 20rpx; color: #a7b5b1; margin-top: 14rpx; }
.ai-card { background: linear-gradient(135deg, #f4fbf9, #eef7f4); border-color: #cfe9e2; }
.ai-head { display: flex; align-items: center; margin-bottom: 14rpx; }
.ai-title { font-size: 28rpx; font-weight: 700; color: #147a6e; margin-left: 10rpx; }
.ai-text { display: block; font-size: 25rpx; color: #2c3e3a; line-height: 1.9; white-space: pre-wrap; }
.ai-model { display: block; font-size: 20rpx; color: #a7b5b1; margin-top: 14rpx; text-align: right; }
.empty-inline { font-size: 23rpx; color: #8fa09c; padding: 20rpx 0; text-align: center; }
</style>
