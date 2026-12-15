<template>
	<mr-layout title="文献知识库" subtitle="分类标签聚合、收藏管理与基于原文的 AI 问答（RAG）">
		<!-- 概览 + 入口 -->
		<view class="mr-card overview-card">
			<view class="ov-stats">
				<view class="ov-stat"><text class="ov-num">{{ facets.total ?? 0 }}</text><text class="ov-label">文献</text></view>
				<view class="ov-stat"><text class="ov-num">{{ facets.favoriteCount ?? 0 }}</text><text class="ov-label">收藏</text></view>
				<view class="ov-stat"><text class="ov-num">{{ facets.categories?.length || 0 }}</text><text class="ov-label">分类</text></view>
				<view class="ov-stat"><text class="ov-num">{{ facets.tags?.length || 0 }}</text><text class="ov-label">标签</text></view>
			</view>
			<view class="ov-actions">
				<view class="ov-btn" @click="goCompare">
					<mr-icon name="layers" :size="18" color="#1d9c8c" />
					<text>多文献对比</text>
				</view>
				<view class="ov-btn" @click="goUpload">
					<mr-icon name="upload" :size="18" color="#4a90c2" />
					<text>上传论文</text>
				</view>
			</view>
		</view>

		<!-- 研究趋势入口 -->
		<view class="mr-card trend-entry" @click="goTrend">
			<view class="te-icon"><mr-icon name="chart" :size="26" color="#fff" /></view>
			<view class="te-main">
				<text class="te-title">研究趋势分析</text>
				<text class="te-desc">年度走势 · 热点关键词 · 新兴方向 · AI 综述</text>
			</view>
			<mr-icon name="chevronRight" :size="18" color="#ffffff" />
		</view>

		<!-- RAG 问答 -->
		<view class="mr-card rag-card">
			<view class="rag-head">
				<view class="rag-title-wrap">
					<mr-icon name="sparkles" :size="20" color="#1d9c8c" />
					<text class="rag-title">基于我的文献提问</text>
				</view>
				<text class="rag-badge">RAG · 引用溯源</text>
			</view>
			<text class="rag-desc">AI 仅依据你已解析文献的原文片段回答，并标注 [编号] 来源；片段不足时会明确说明，不编造。</text>

			<!-- 范围限定 -->
			<view class="scope-box" @click="showScope = !showScope">
				<mr-icon name="library" :size="15" color="#1d9c8c" />
				<text class="scope-text">{{ scopeText }}</text>
				<mr-icon :name="showScope ? 'chevronDown' : 'chevronRight'" :size="15" color="#8fa09c" />
			</view>
			<view v-if="showScope" class="scope-list">
				<view class="scope-all" :class="{ 'is-on': !scopeIds.length }" @click="scopeIds = []">全部文献</view>
				<view
					v-for="l in recentLits"
					:key="l._id"
					class="scope-chip"
					:class="{ 'is-on': scopeIds.includes(l._id) }"
					@click="toggleScope(l._id)"
				>
					<text class="scope-chip-text mr-ellipsis">{{ l.title }}</text>
				</view>
				<text v-if="!recentLits.length" class="empty-inline">暂无文献，请先上传并解析。</text>
			</view>

			<!-- 问答输入 -->
			<view class="ask-row">
				<input
					class="ask-input"
					v-model="question"
					placeholder="例如：这些研究中脓毒症预后模型常用哪些指标？"
					placeholder-class="ph"
					confirm-type="send"
					@confirm="ask"
				/>
				<view class="ask-btn" :class="{ 'is-disabled': asking || !question.trim() }" @click="ask">
					<mr-icon name="arrowRight" :size="20" color="#fff" />
				</view>
			</view>

			<!-- 问答记录 -->
			<view v-for="(qa, i) in qaList" :key="i" class="qa-block">
				<view class="qa-q"><text class="qa-q-label">问</text><text class="qa-q-text">{{ qa.question }}</text></view>
				<view v-if="qa.loading" class="qa-loading"><view class="mr-spinner" /><text>正在检索文献片段并生成回答…</text></view>
				<template v-else>
					<view class="qa-a">
						<text class="qa-a-label">答</text>
						<text class="qa-a-text">{{ qa.answer }}</text>
					</view>
					<view v-if="qa.citations?.length" class="cite-list">
						<text class="cite-title">引用来源（{{ qa.citations.length }}）</text>
						<view v-for="c in qa.citations" :key="c.index" class="cite-card" @click="openLit(c.literatureId)">
							<view class="cite-head">
								<text class="cite-index">[{{ c.index }}]</text>
								<text class="cite-title-text mr-ellipsis">{{ c.title }}</text>
								<text v-if="c.page" class="mr-tag mr-tag--gray">P{{ c.page }}</text>
							</view>
							<text v-if="c.section" class="cite-section">{{ c.section }}</text>
							<text class="cite-quote mr-ellipsis-2">{{ c.quote }}</text>
						</view>
					</view>
				</template>
			</view>
		</view>

		<!-- 分类 -->
		<view v-if="facets.categories?.length" class="mr-card">
			<view class="mr-section-title">研究分类</view>
			<view class="facet-chips">
				<view v-for="c in facets.categories" :key="c.name" class="facet-chip" @click="goCategory(c.name)">
					<text>{{ c.name }}</text><text class="facet-count">{{ c.count }}</text>
				</view>
			</view>
		</view>

		<!-- 标签 -->
		<view v-if="facets.tags?.length" class="mr-card">
			<view class="mr-section-title">热门标签</view>
			<view class="facet-chips">
				<view v-for="t in facets.tags.slice(0, 20)" :key="t.name" class="facet-chip facet-chip--tag" @click="goTag(t.name)">
					<text>#{{ t.name }}</text><text class="facet-count">{{ t.count }}</text>
				</view>
			</view>
		</view>

		<!-- 收藏 -->
		<view class="mr-card">
			<view class="mr-section-title">我的收藏</view>
			<view v-if="!favorites.length" class="empty-inline">还没有收藏文献，在文献库中点亮星标即可在此快速访问。</view>
			<view v-for="l in favorites" :key="l._id" class="fav-item" @click="openLit(l._id)">
				<view class="fav-icon"><mr-icon name="bookmark" :size="17" color="#e8b339" /></view>
				<view class="fav-main">
					<text class="fav-title mr-ellipsis">{{ l.title }}</text>
					<text class="fav-meta">{{ l.journal || '未填写期刊' }} · {{ l.year || '—' }}</text>
				</view>
				<mr-icon name="chevronRight" :size="16" color="#c4d2ce" />
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { knowledgeApi } from '@/api/knowledge'
import { literatureApi } from '@/api/literature'
import { storage } from '@/utils/storage'

const facets = ref({})
const favorites = ref([])
const recentLits = ref([])
const question = ref('')
const qaList = ref([])
const asking = ref(false)
const showScope = ref(false)
const scopeIds = ref([])

const scopeText = computed(() => {
	if (!scopeIds.value.length) return '检索范围：全部已解析文献'
	return `检索范围：已限定 ${scopeIds.value.length} 篇文献`
})

function toggleScope(id) {
	const i = scopeIds.value.indexOf(id)
	if (i >= 0) scopeIds.value.splice(i, 1)
	else scopeIds.value.push(id)
}

async function ask() {
	const q = question.value.trim()
	if (!q || asking.value) return
	asking.value = true
	const qa = { question: q, loading: true, answer: '', citations: [] }
	qaList.value.unshift(qa)
	question.value = ''
	try {
		const res = await knowledgeApi.ragQuery(q, scopeIds.value)
		qa.loading = false
		qa.answer = res.answer
		qa.citations = res.citations || []
	} catch (e) {
		qa.loading = false
		qa.answer = '问答失败：' + (e.message || '请确认已配置 AI Key 且文献已解析。')
	} finally {
		asking.value = false
	}
}

function goCompare() {
	uni.navigateTo({ url: '/pages/knowledge/compare' })
}
function goTrend() {
	uni.navigateTo({ url: '/pages/knowledge/trend' })
}
function goUpload() {
	uni.navigateTo({ url: '/pages/literature/upload' })
}
function goCategory(name) {
	storage.set('lit_list_filter', { category: name })
	uni.navigateTo({ url: '/pages/literature/list' })
}
function goTag(name) {
	storage.set('lit_list_filter', { keyword: name })
	uni.navigateTo({ url: '/pages/literature/list' })
}
function openLit(id) {
	if (id) uni.navigateTo({ url: `/pages/literature/detail?id=${id}` })
}

async function load() {
	try {
		const [f, fav, recent] = await Promise.all([
			knowledgeApi.getFacets(),
			knowledgeApi.listCollections().catch(() => []),
			literatureApi.list({ page: 1, pageSize: 30 }).catch(() => ({ list: [] }))
		])
		facets.value = f || {}
		favorites.value = Array.isArray(fav) ? fav : (fav?.list || [])
		recentLits.value = recent?.list || recent?.data || (Array.isArray(recent) ? recent : [])
	} catch (e) {}
}

onShow(load)
</script>

<style lang="scss" scoped>
.overview-card { background: linear-gradient(135deg, #f0faf7, #e7f4f0); }
.ov-stats { display: flex; }
.ov-stat { flex: 1; display: flex; flex-direction: column; align-items: center; }
.ov-num { font-size: 42rpx; font-weight: 700; color: #147a6e; }
.ov-label { font-size: 21rpx; color: #5a706a; margin-top: 4rpx; }
.ov-actions { display: flex; gap: 18rpx; margin-top: 24rpx; }
.ov-btn { flex: 1; height: 76rpx; border-radius: 14rpx; background: #fff; display: flex; align-items: center; justify-content: center; font-size: 25rpx; color: #1e2d2a; box-shadow: 0 4rpx 14rpx rgba(30,45,42,.06); }
.ov-btn text { margin-left: 10rpx; }
.trend-entry { display: flex; align-items: center; padding: 24rpx 26rpx; background: linear-gradient(135deg, #1d9c8c, #2fb8a6); }
.te-icon { width: 76rpx; height: 76rpx; border-radius: 18rpx; background: rgba(255,255,255,.18); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.te-main { flex: 1; min-width: 0; margin: 0 18rpx; }
.te-title { display: block; font-size: 29rpx; font-weight: 700; color: #fff; }
.te-desc { display: block; font-size: 21rpx; color: rgba(255,255,255,.88); margin-top: 6rpx; }
.rag-head { display: flex; align-items: center; justify-content: space-between; }
.rag-title-wrap { display: flex; align-items: center; }
.rag-title { font-size: 29rpx; font-weight: 700; color: #1e2d2a; margin-left: 10rpx; }
.rag-badge { font-size: 19rpx; color: #1d9c8c; background: #e3f5f1; border-radius: 8rpx; padding: 4rpx 12rpx; }
.rag-desc { display: block; font-size: 22rpx; color: #8fa09c; line-height: 1.6; margin: 14rpx 0 18rpx; }
.scope-box { display: flex; align-items: center; padding: 16rpx 20rpx; background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 12rpx; font-size: 23rpx; color: #4a6b64; }
.scope-text { flex: 1; margin: 0 10rpx; }
.scope-list { display: flex; flex-wrap: wrap; gap: 12rpx; margin-top: 14rpx; }
.scope-all, .scope-chip { display: inline-flex; align-items: center; max-width: 100%; height: 56rpx; padding: 0 18rpx; border-radius: 999rpx; border: 1rpx solid #d8e4e0; background: #fff; font-size: 22rpx; color: #556763; }
.scope-all.is-on, .scope-chip.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; }
.scope-chip-text { max-width: 320rpx; }
.ask-row { display: flex; align-items: center; gap: 14rpx; margin-top: 20rpx; }
.ask-input { flex: 1; min-width: 0; height: 84rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 42rpx; background: #fbfdfc; font-size: 25rpx; }
.ph { color: #a7b5b1; }
.ask-btn { width: 84rpx; height: 84rpx; border-radius: 50%; background: #2fb8a6; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.ask-btn.is-disabled { opacity: .5; }
.qa-block { margin-top: 26rpx; padding-top: 22rpx; border-top: 1rpx solid #f0f5f3; }
.qa-q { display: flex; align-items: flex-start; }
.qa-q-label, .qa-a-label { width: 44rpx; height: 44rpx; border-radius: 12rpx; display: flex; align-items: center; justify-content: center; font-size: 24rpx; font-weight: 700; flex-shrink: 0; }
.qa-q-label { background: #e3f5f1; color: #147a6e; }
.qa-q-text { flex: 1; font-size: 26rpx; color: #1e2d2a; font-weight: 600; line-height: 1.6; margin-left: 14rpx; }
.qa-loading { display: flex; align-items: center; gap: 14rpx; margin: 18rpx 0 0 58rpx; font-size: 23rpx; color: #8fa09c; }
.qa-a { display: flex; align-items: flex-start; margin-top: 16rpx; }
.qa-a-label { background: #eef2f7; color: #4a6b8c; }
.qa-a-text { flex: 1; font-size: 25rpx; color: #3a4d49; line-height: 1.9; white-space: pre-wrap; margin-left: 14rpx; }
.cite-list { margin: 18rpx 0 0 58rpx; }
.cite-title { display: block; font-size: 22rpx; font-weight: 600; color: #147a6e; margin-bottom: 10rpx; }
.cite-card { background: #f8fbfa; border-left: 5rpx solid #2fb8a6; border-radius: 10rpx; padding: 16rpx 18rpx; margin-bottom: 12rpx; }
.cite-head { display: flex; align-items: center; }
.cite-index { font-size: 22rpx; font-weight: 700; color: #1d9c8c; margin-right: 10rpx; }
.cite-title-text { flex: 1; min-width: 0; font-size: 23rpx; font-weight: 600; color: #1e2d2a; }
.cite-section { display: block; font-size: 20rpx; color: #8fa09c; margin: 6rpx 0; }
.cite-quote { display: block; font-size: 21rpx; color: #556763; line-height: 1.65; font-style: italic; }
.facet-chips { display: flex; flex-wrap: wrap; gap: 14rpx; }
.facet-chip { display: inline-flex; align-items: center; height: 60rpx; padding: 0 22rpx; border-radius: 999rpx; background: #f0faf7; border: 1rpx solid #cfe9e2; font-size: 24rpx; color: #147a6e; }
.facet-chip--tag { background: #f4f7fb; border-color: #dde7f0; color: #4a6b8c; }
.facet-count { font-size: 20rpx; color: #8fa09c; margin-left: 10rpx; }
.fav-item { display: flex; align-items: center; padding: 18rpx 0; border-bottom: 1rpx solid #f0f5f3; }
.fav-item:last-child { border-bottom: none; }
.fav-icon { width: 64rpx; height: 64rpx; border-radius: 14rpx; background: #fbf6e6; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.fav-main { flex: 1; min-width: 0; margin: 0 14rpx; }
.fav-title { display: block; font-size: 26rpx; font-weight: 600; color: #1e2d2a; }
.fav-meta { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 6rpx; }
.empty-inline { font-size: 23rpx; color: #8fa09c; padding: 10rpx 0; }
</style>
