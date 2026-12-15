<template>
	<mr-layout title="科研前沿" subtitle="自动追踪你关注方向的最新文献与资讯（PubMed / arXiv）">
		<!-- 顶部概览 + 操作 -->
		<view class="mr-card feed-hero">
			<view class="hero-left">
				<view class="hero-title-row">
					<mr-icon name="activity" :size="20" color="#1d9c8c" />
					<text class="hero-title">最新文献追踪</text>
				</view>
				<text class="hero-desc">按你关注的研究主题，自动抓取近 7 / 30 天的 PubMed 与 arXiv 新文献，每人数据与 API Key 相互独立。</text>
				<view class="hero-stats">
					<view class="hero-stat"><text class="hs-num">{{ overview.subscriptionCount || 0 }}</text><text class="hs-label">关注主题</text></view>
					<view class="hero-stat"><text class="hs-num">{{ overview.total || 0 }}</text><text class="hs-label">已收录</text></view>
					<view class="hero-stat"><text class="hs-num hs-unread">{{ overview.unread || 0 }}</text><text class="hs-label">未读</text></view>
					<view class="hero-stat"><text class="hs-num">{{ overview.favorite || 0 }}</text><text class="hs-label">收藏</text></view>
				</view>
			</view>
			<view class="hero-actions">
				<view class="mr-btn mr-btn-primary hero-fetch" :class="{ 'is-loading': fetching }" @click="onFetch">
					<mr-icon :name="fetching ? 'refresh' : 'download'" :size="17" color="#fff" :class="{ 'spin-icon': fetching }" />
					<text>{{ fetching ? '抓取中…' : '立即更新' }}</text>
				</view>
				<view class="mr-btn mr-btn-outline hero-manage" @click="openSubs">
					<mr-icon name="tag" :size="16" color="#1d9c8c" />
					<text>管理关注主题</text>
				</view>
			</view>
		</view>

		<!-- 时间窗口 + 来源 + 筛选 -->
		<view class="mr-card filter-card">
			<view class="filter-row">
				<text class="filter-label">时间</text>
				<view class="seg">
					<view class="seg-item" :class="{ 'is-active': days === 7 }" @click="changeDays(7)">近 7 天</view>
					<view class="seg-item" :class="{ 'is-active': days === 30 }" @click="changeDays(30)">近 30 天</view>
				</view>
				<text class="filter-label" style="margin-left:24rpx">来源</text>
				<view class="seg">
					<view class="seg-item" :class="{ 'is-active': source === 'all' }" @click="changeSource('all')">全部</view>
					<view class="seg-item" :class="{ 'is-active': source === 'pubmed' }" @click="changeSource('pubmed')">PubMed</view>
					<view class="seg-item" :class="{ 'is-active': source === 'arxiv' }" @click="changeSource('arxiv')">arXiv</view>
				</view>
				<text class="filter-label" style="margin-left:24rpx">排序</text>
				<view class="seg">
					<view class="seg-item" :class="{ 'is-active': sort === 'relevance' }" @click="changeSort('relevance')">相关优先</view>
					<view class="seg-item" :class="{ 'is-active': sort === 'latest' }" @click="changeSort('latest')">最新优先</view>
				</view>
			</view>
			<view class="filter-row filter-row--second">
				<view class="search-box">
					<mr-icon name="search" :size="17" color="#8fa09c" />
					<input v-model="q" class="search-input" placeholder="在结果中搜索标题 / 摘要 / 作者" confirm-type="search" @confirm="reload" />
					<view v-if="q" class="search-clear" @click="q = ''; reload()"><mr-icon name="close" :size="14" color="#8fa09c" /></view>
				</view>
				<view class="filter-toggle" :class="{ 'is-active': onlyUnread }" @click="toggleUnread">
					<mr-icon name="bell" :size="15" :color="onlyUnread ? '#1d9c8c' : '#8fa09c'" />
					<text>仅未读</text>
				</view>
				<view class="filter-toggle" :class="{ 'is-active': onlyFav }" @click="toggleFavFilter">
					<mr-icon name="star" :size="15" :color="onlyFav ? '#e8b339' : '#8fa09c'" />
					<text>收藏</text>
				</view>
			</view>
			<scroll-view v-if="activeKeywords.length" scroll-x class="kw-scroll" :show-scrollbar="false">
				<view
					v-for="k in activeKeywords"
					:key="k"
					class="kw-chip"
					:class="{ 'is-active': keywordFilter === k }"
					@click="toggleKeyword(k)"
				>
					<mr-icon name="tag" :size="12" :color="keywordFilter === k ? '#fff' : '#1d9c8c'" />
					<text>{{ k }}</text>
				</view>
			</scroll-view>
		</view>

		<!-- 抓取提示 -->
		<view v-if="lastFetchTip" class="fetch-tip" :class="lastFetchTip.ok ? 'is-ok' : 'is-warn'">
			<mr-icon :name="lastFetchTip.ok ? 'checkCircle' : 'alert'" :size="16" :color="lastFetchTip.ok ? '#3fa97a' : '#d99a2b'" />
			<text class="fetch-tip-text">{{ lastFetchTip.text }}</text>
		</view>

		<!-- 列表 -->
		<view v-if="loading && !list.length" class="mr-card">
			<view v-for="i in 3" :key="i" class="skeleton-row">
				<view class="mr-skeleton" style="height:30rpx;width:72%;margin-bottom:16rpx" />
				<view class="mr-skeleton" style="height:22rpx;width:100%;margin-bottom:10rpx" />
				<view class="mr-skeleton" style="height:22rpx;width:82%" />
			</view>
		</view>

		<mr-empty
			v-else-if="!list.length"
			icon="activity"
			:title="emptyTitle"
			:desc="emptyDesc"
			:action-text="emptyActionText"
			@action="onEmptyAction"
		/>

		<view v-else>
			<view v-for="item in list" :key="item._id" class="mr-card feed-card mr-card--clickable" @click="openDetail(item)">
				<view class="feed-card-head">
					<view class="feed-source" :class="'src-' + item.source">
						<text>{{ item.source === 'pubmed' ? 'PubMed' : 'arXiv' }}</text>
					</view>
					<text v-if="item.published_date" class="feed-date">{{ item.published_date }}</text>
					<view class="feed-card-actions">
						<view class="icon-btn" @click.stop="toggleFav(item)">
							<mr-icon name="star" :size="19" :color="item.favorite ? '#e8b339' : '#cdd8d4'" />
						</view>
					</view>
				</view>
				<text class="feed-title mr-ellipsis-2">{{ item.title || '（无标题）' }}</text>
				<text v-if="authorsText(item)" class="feed-authors mr-ellipsis">{{ authorsText(item) }}</text>
				<text v-if="item.abstract" class="feed-abstract mr-ellipsis-2">{{ item.abstract }}</text>
				<view class="feed-tags">
					<text v-for="k in (item.matched_keywords || []).slice(0, 4)" :key="k" class="mr-tag mr-tag--blue">{{ k }}</text>
					<text v-if="item.imported_literature_id" class="mr-tag mr-tag--gray">已入文献库</text>
					<text v-if="item.ai_interpretation" class="mr-tag mr-tag--warn">已 AI 解读</text>
				</view>
				<view class="feed-foot">
					<view class="feed-read" @click.stop="markRead(item)">
						<mr-icon :name="item.read ? 'checkCircle' : 'eye'" :size="14" :color="item.read ? '#3fa97a' : '#8fa09c'" />
						<text>{{ item.read ? '已读' : '标为已读' }}</text>
					</view>
					<view class="feed-foot-right">
						<text v-if="item.journal" class="feed-journal mr-ellipsis">{{ item.journal }}</text>
						<view class="feed-link" @click.stop="openUrl(item.url)">
							<mr-icon name="link" :size="14" color="#1d9c8c" />
							<text>原文</text>
						</view>
					</view>
				</view>
			</view>

			<view class="load-more" @click="loadMore">
				<text v-if="loadingMore">加载中…</text>
				<text v-else-if="hasMore">加载更多</text>
				<text v-else>— 已加载全部 —</text>
			</view>
		</view>

		<!-- 管理关注主题弹层 -->
		<view v-if="showSubs" class="mr-modal-mask" @click="showSubs = false">
			<view class="mr-modal-panel subs-panel" @click.stop>
				<view class="modal-head">
					<text class="modal-title">管理关注主题</text>
					<view class="modal-close" @click="showSubs = false"><mr-icon name="close" :size="18" color="#556763" /></view>
				</view>
				<scroll-view scroll-y class="subs-body">
					<view class="subs-add">
						<input v-model="newKeyword" class="subs-input" placeholder="输入研究主题，如：脓毒症、机器学习、SOFA" confirm-type="done" @confirm="addKeyword" />
						<view class="mr-btn mr-btn-primary subs-add-btn" @click="addKeyword">添加</view>
					</view>
					<view class="subs-sync" @click="syncFromLit">
						<mr-icon name="library" :size="16" color="#1d9c8c" />
						<text>从我的文献关键词一键同步</text>
					</view>
					<view v-if="!subscriptions.length" class="subs-empty">还没有关注主题，可手动添加或从文献同步。</view>
					<view v-for="s in subscriptions" :key="s._id" class="subs-item">
						<view class="subs-info">
							<text class="subs-name">{{ s.keyword }}</text>
							<text class="subs-meta">{{ s.query && s.query !== s.keyword ? s.query : '中文/英文均可' }} · 最近命中 {{ s.last_count || 0 }} 篇</text>
						</view>
						<view class="subs-ops">
							<view class="subs-switch" :class="{ 'is-on': s.enabled }" @click="toggleSub(s)">
								<view class="subs-switch-dot" />
							</view>
							<view class="subs-del" @click="removeSub(s)"><mr-icon name="trash" :size="17" color="#d96557" /></view>
						</view>
					</view>
				</scroll-view>
				<view class="subs-foot">
					<text class="subs-tip">最多关注 30 个主题；停用后不再参与抓取，数据保留。</text>
				</view>
			</view>
		</view>

		<!-- 文献详情弹层 -->
		<view v-if="detail" class="mr-modal-mask" @click="closeDetail">
			<view class="mr-modal-panel detail-panel" @click.stop>
				<view class="modal-head">
					<text class="modal-title mr-ellipsis">文献详情</text>
					<view class="modal-close" @click="closeDetail"><mr-icon name="close" :size="18" color="#556763" /></view>
				</view>
				<scroll-view scroll-y class="detail-body">
					<view class="detail-source-row">
						<view class="feed-source" :class="'src-' + detail.source"><text>{{ detail.source === 'pubmed' ? 'PubMed' : 'arXiv' }}</text></view>
						<text v-if="detail.published_date" class="detail-date">{{ detail.published_date }}</text>
						<text v-if="detail.doi" class="detail-doi">DOI: {{ detail.doi }}</text>
					</view>
					<text class="detail-title">{{ detail.title }}</text>
					<text v-if="authorsText(detail)" class="detail-authors">{{ authorsText(detail) }}</text>
					<text v-if="detail.journal" class="detail-journal">{{ detail.journal }}</text>

					<view class="detail-tags">
						<text v-for="k in (detail.matched_keywords || [])" :key="k" class="mr-tag mr-tag--blue">命中：{{ k }}</text>
					</view>

					<view v-if="detail.abstract" class="detail-section">
						<text class="detail-h">摘要</text>
						<text class="detail-abstract">{{ detail.abstract }}</text>
					</view>

					<view class="detail-section">
						<view class="ai-head">
							<text class="detail-h" style="margin:0">AI 深度解读</text>
							<view class="ai-regen" @click="runAi(true)">
								<mr-icon name="refresh" :size="13" color="#1d9c8c" />
								<text>{{ detail.ai_interpretation ? '重新解读' : '生成解读' }}</text>
							</view>
						</view>
						<view v-if="aiLoading" class="ai-loading">
							<view class="mr-spinner" style="width:28rpx;height:28rpx;border-width:3rpx" />
							<text>正在用你自己的 DeepSeek Key 解读…</text>
						</view>
						<text v-else-if="detail.ai_interpretation" class="ai-content">{{ detail.ai_interpretation }}</text>
						<view v-else class="ai-empty">
							<text>点击「生成解读」，AI 将基于题录与摘要给出核心结论、方法、发现与相关性（约 30 秒，消耗你自己的 API 额度）。</text>
						</view>
					</view>
				</scroll-view>
				<view class="detail-foot">
					<view class="mr-btn mr-btn-outline detail-btn" @click="openUrl(detail.url)">
						<mr-icon name="link" :size="16" color="#1d9c8c" /><text>打开原文</text>
					</view>
					<view class="mr-btn mr-btn-outline detail-btn" @click="toggleFav(detail)">
						<mr-icon name="star" :size="16" :color="detail.favorite ? '#e8b339' : '#1d9c8c'" /><text>{{ detail.favorite ? '已收藏' : '收藏' }}</text>
					</view>
					<view class="mr-btn mr-btn-primary detail-btn detail-btn--primary" @click="importToLib">
						<mr-icon name="library" :size="16" color="#fff" /><text>{{ detail.imported_literature_id ? '已加入文献库' : '加入文献库' }}</text>
					</view>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow, onReachBottom } from '@dcloudio/uni-app'
import { feedApi } from '@/api/feed'

const days = ref(30)
const source = ref('all')
const sort = ref('relevance')
const q = ref('')
const onlyUnread = ref(false)
const onlyFav = ref(false)
const keywordFilter = ref('')

const list = ref([])
const page = ref(1)
const pageSize = 10
const total = ref(0)
const loading = ref(false)
const loadingMore = ref(false)
const fetching = ref(false)
const overview = ref({})
const lastFetchTip = ref(null)

const showSubs = ref(false)
const subscriptions = ref([])
const newKeyword = ref('')

const detail = ref(null)
const aiLoading = ref(false)

const hasMore = computed(() => list.value.length < total.value)
const activeKeywords = computed(() => {
	const set = new Set()
	for (const it of list.value) (it.matched_keywords || []).forEach((k) => set.add(k))
	return Array.from(set).slice(0, 12)
})

const emptyTitle = computed(() => {
	if (subscriptions.value.length === 0) return '还没有关注主题'
	if (fetching.value) return '正在抓取最新文献…'
	return '当前条件下暂无文献'
})
const emptyDesc = computed(() => {
	if (subscriptions.value.length === 0) return '先添加你关注的研究方向（如脓毒症、机器学习），或从已上传论文的关键词一键同步，添加后系统会自动抓取最新文献。'
	return '刚添加的主题会自动抓取（约十几秒）；也可切换到「近 30 天」、更换来源或点击右上角「立即更新」重新抓取。'
})
const emptyActionText = computed(() => (subscriptions.value.length === 0 ? '管理关注主题' : '立即更新'))

function authorsText(item) {
	if (Array.isArray(item.authors) && item.authors.length) return item.authors.slice(0, 6).join('、')
	return ''
}

async function loadOverview() {
	try {
		overview.value = await feedApi.getOverview()
	} catch (e) {}
}

async function loadSubscriptions() {
	try {
		const res = await feedApi.getSubscriptions()
		subscriptions.value = res?.list || []
	} catch (e) {}
}

async function load(reset = false) {
	if (reset) {
		page.value = 1
		list.value = []
	}
	loading.value = true
	try {
		const params = {
			page: page.value,
			pageSize,
			days: days.value,
			source: source.value,
			sort: sort.value,
			q: q.value.trim()
		}
		if (onlyUnread.value) params.onlyUnread = true
		if (onlyFav.value) params.favorite = true
		if (keywordFilter.value) params.keyword = keywordFilter.value
		const res = await feedApi.listItems(params)
		const rows = res?.list || []
		total.value = res?.total ?? rows.length
		list.value = reset ? rows : [...list.value, ...rows]
	} catch (e) {
		if (reset) list.value = []
	} finally {
		loading.value = false
	}
}

async function loadMore() {
	if (!hasMore.value || loadingMore.value) return
	loadingMore.value = true
	page.value += 1
	await load(false)
	loadingMore.value = false
}

function reload() {
	load(true)
}
function changeDays(d) {
	if (days.value === d) return
	days.value = d
	load(true)
}
function changeSource(s) {
	if (source.value === s) return
	source.value = s
	load(true)
}
function changeSort(s) {
	if (sort.value === s) return
	sort.value = s
	load(true)
}
function toggleUnread() {
	onlyUnread.value = !onlyUnread.value
	load(true)
}
function toggleFavFilter() {
	onlyFav.value = !onlyFav.value
	load(true)
}
function toggleKeyword(k) {
	keywordFilter.value = keywordFilter.value === k ? '' : k
	load(true)
}

async function onFetch() {
	if (fetching.value) return
	if (!subscriptions.value.length) {
		uni.showToast({ title: '请先添加关注主题', icon: 'none' })
		openSubs()
		return
	}
	fetching.value = true
	lastFetchTip.value = null
	try {
		const res = await feedApi.fetchNow({ days: days.value, sources: ['pubmed', 'arxiv'] })
		const errs = res?.errors || []
		const zero = res?.zeroHit || []
		if (errs.length) {
			lastFetchTip.value = { ok: false, text: `已更新 ${res?.fetched || 0} 篇；部分来源暂不可用（${errs[0]}），可稍后重试。` }
		} else if (zero.length) {
			lastFetchTip.value = {
				ok: false,
				text: `更新完成：共 ${res?.fetched || 0} 篇，新增 ${res?.inserted || 0} 篇。以下主题近 ${res?.days || days.value} 天暂无新文献：${zero.slice(0, 6).join('、')}${zero.length > 6 ? ' 等' : ''}，可切换「近 30 天」后重新更新，或换用更通用的英文关键词。`
			}
		} else {
			lastFetchTip.value = {
				ok: true,
				text: `更新完成：共 ${res?.fetched || 0} 篇，新增 ${res?.inserted || 0} 篇，更新 ${res?.updated || 0} 篇（近 ${res?.days || days.value} 天）。`
			}
		}
		await Promise.all([loadOverview(), load(true)])
	} catch (e) {
		lastFetchTip.value = { ok: false, text: e?.message || '抓取失败，请稍后重试' }
	} finally {
		fetching.value = false
	}
}

function openSubs() {
	showSubs.value = true
	loadSubscriptions()
}

async function addKeyword() {
	const kw = newKeyword.value.trim()
	if (!kw) {
		uni.showToast({ title: '请输入主题', icon: 'none' })
		return
	}
	try {
		await feedApi.addSubscription(kw, 'all')
		newKeyword.value = ''
		await loadSubscriptions()
		await loadOverview()
		// 添加后立即关闭弹层并自动抓取，无需用户再手动点“立即更新”
		showSubs.value = false
		await onFetch()
	} catch (e) {}
}

async function removeSub(s) {
	const res = await new Promise((resolve) => {
		uni.showModal({
			title: '删除关注主题',
			content: `确定不再关注「${s.keyword}」吗？已抓取的文献会保留。`,
			confirmText: '删除',
			confirmColor: '#d96557',
			success: resolve
		})
	})
	if (!res.confirm) return
	try {
		await feedApi.removeSubscription(s._id)
		uni.showToast({ title: '已删除', icon: 'none' })
		await loadSubscriptions()
		await loadOverview()
	} catch (e) {}
}

async function toggleSub(s) {
	try {
		await feedApi.toggleSubscription(s._id, !s.enabled)
		s.enabled = !s.enabled
	} catch (e) {}
}

async function syncFromLit() {
	try {
		const res = await feedApi.syncFromLiterature()
		uni.showToast({ title: `已同步 ${res?.added ?? 0} 个主题`, icon: 'none' })
		await loadSubscriptions()
		await loadOverview()
	} catch (e) {}
}

function openDetail(item) {
	detail.value = item
	// 进入详情即标记已读（静默，不打断）
	if (!item.read) {
		feedApi.markRead(item._id, true).then(() => {
			item.read = true
			loadOverview()
		}).catch(() => {})
	}
}
function closeDetail() {
	detail.value = null
}

async function toggleFav(item) {
	const next = !item.favorite
	try {
		await feedApi.toggleFavorite(item._id, next)
		item.favorite = next
		loadOverview()
	} catch (e) {}
}

async function markRead(item) {
	if (item.read) return
	try {
		await feedApi.markRead(item._id, true)
		item.read = true
		loadOverview()
	} catch (e) {}
}

async function runAi(force) {
	if (!detail.value || aiLoading.value) return
	aiLoading.value = true
	try {
		const res = await feedApi.aiInterpret(detail.value._id, force)
		detail.value.ai_interpretation = res?.content || ''
		detail.value.ai_interpreted_at = Date.now()
		const target = list.value.find((x) => x._id === detail.value._id)
		if (target) target.ai_interpretation = detail.value.ai_interpretation
	} catch (e) {
		// callCo 已统一提示（如未配置 Key）
	} finally {
		aiLoading.value = false
	}
}

async function importToLib() {
	if (!detail.value) return
	if (detail.value.imported_literature_id) {
		uni.showToast({ title: '该文献已在文献库中', icon: 'none' })
		return
	}
	try {
		const res = await feedApi.importToLibrary(detail.value._id)
		detail.value.imported_literature_id = res?.literatureId || ''
		const target = list.value.find((x) => x._id === detail.value._id)
		if (target) target.imported_literature_id = detail.value.imported_literature_id
		uni.showToast({ title: '已加入文献库', icon: 'success' })
	} catch (e) {}
}

function openUrl(url) {
	if (!url) return
	// #ifdef H5
	window.open(url, '_blank')
	// #endif
	// #ifndef H5
	uni.setClipboardData({
		data: url,
		success: () => uni.showToast({ title: '链接已复制', icon: 'none' })
	})
	// #endif
}

function onEmptyAction() {
	if (subscriptions.value.length === 0) openSubs()
	else onFetch()
}

const autoTried = ref(false)
onShow(async () => {
	await Promise.all([loadOverview(), loadSubscriptions()])
	await load(true)
	// 首次进入且已有关注主题、但一条文献都没有（如刚从文献同步主题、从未抓取），自动抓取一次
	if (!autoTried.value) {
		autoTried.value = true
		if (subscriptions.value.length && !(overview.value.total > 0)) {
			onFetch()
		}
	}
})
onReachBottom(() => loadMore())
</script>

<style lang="scss" scoped>
.feed-hero {
	display: flex;
	justify-content: space-between;
	align-items: flex-start;
	gap: 24rpx;
	flex-wrap: wrap;
}
.hero-left {
	flex: 1;
	min-width: 320rpx;
}
.hero-title-row {
	display: flex;
	align-items: center;
	gap: 10rpx;
}
.hero-title {
	font-size: 32rpx;
	font-weight: 700;
	color: #1e2d2a;
}
.hero-desc {
	display: block;
	font-size: 23rpx;
	color: #7a8b87;
	line-height: 1.7;
	margin-top: 12rpx;
}
.hero-stats {
	display: flex;
	gap: 36rpx;
	margin-top: 22rpx;
}
.hero-stat {
	display: flex;
	flex-direction: column;
}
.hs-num {
	font-size: 36rpx;
	font-weight: 700;
	color: #1d9c8c;
}
.hs-unread {
	color: #d99a2b;
}
.hs-label {
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 2rpx;
}
.hero-actions {
	display: flex;
	flex-direction: column;
	gap: 14rpx;
	min-width: 240rpx;
}
.hero-fetch,
.hero-manage {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	height: 76rpx;
	font-size: 26rpx;
}
.hero-fetch.is-loading {
	opacity: 0.75;
}
.spin-icon {
	animation: mr-spin 1s linear infinite;
}
@keyframes mr-spin {
	to {
		transform: rotate(360deg);
	}
}

.filter-card {
	padding: 22rpx 24rpx;
}
.filter-row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 12rpx;
}
.filter-row--second {
	margin-top: 18rpx;
}
.filter-label {
	font-size: 24rpx;
	color: #556763;
	font-weight: 600;
}
.seg {
	display: inline-flex;
	background: #f1f6f4;
	border-radius: 12rpx;
	padding: 4rpx;
}
.seg-item {
	padding: 10rpx 24rpx;
	font-size: 23rpx;
	color: #556763;
	border-radius: 9rpx;
}
.seg-item.is-active {
	background: #fff;
	color: #1d9c8c;
	font-weight: 600;
	box-shadow: 0 2rpx 8rpx rgba(29, 156, 140, 0.15);
}
.search-box {
	flex: 1;
	min-width: 280rpx;
	display: flex;
	align-items: center;
	height: 68rpx;
	background: #f5faf8;
	border: 1rpx solid #e4eeeb;
	border-radius: 12rpx;
	padding: 0 18rpx;
}
.search-input {
	flex: 1;
	font-size: 25rpx;
	margin-left: 10rpx;
	color: #1e2d2a;
}
.search-clear {
	width: 36rpx;
	height: 36rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.filter-toggle {
	display: flex;
	align-items: center;
	gap: 6rpx;
	height: 68rpx;
	padding: 0 22rpx;
	border-radius: 12rpx;
	background: #f5faf8;
	border: 1rpx solid #e4eeeb;
	font-size: 23rpx;
	color: #556763;
}
.filter-toggle.is-active {
	background: #e3f5f1;
	border-color: #2fb8a6;
	color: #1d9c8c;
	font-weight: 600;
}
.kw-scroll {
	white-space: nowrap;
	margin-top: 18rpx;
}
.kw-chip {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	height: 56rpx;
	padding: 0 20rpx;
	margin-right: 12rpx;
	border-radius: 999rpx;
	background: #fff;
	border: 1rpx solid #cfe7e1;
	font-size: 22rpx;
	color: #1d9c8c;
}
.kw-chip.is-active {
	background: #2fb8a6;
	border-color: #2fb8a6;
	color: #fff;
}

.fetch-tip {
	display: flex;
	align-items: center;
	gap: 10rpx;
	padding: 18rpx 24rpx;
	border-radius: 14rpx;
	margin: 18rpx 0;
	font-size: 23rpx;
	line-height: 1.6;
}
.fetch-tip.is-ok {
	background: #eef9f3;
	color: #2f8a5e;
	border: 1rpx solid #cdeedb;
}
.fetch-tip.is-warn {
	background: #fdf6e8;
	color: #a9741a;
	border: 1rpx solid #f3e2b8;
}
.fetch-tip-text {
	flex: 1;
}

.skeleton-row {
	padding: 12rpx 0;
}
.feed-card {
	padding: 26rpx 28rpx;
}
.feed-card-head {
	display: flex;
	align-items: center;
	gap: 14rpx;
}
.feed-source {
	padding: 4rpx 14rpx;
	border-radius: 8rpx;
	font-size: 20rpx;
	font-weight: 700;
	letter-spacing: 0.5rpx;
}
.src-pubmed {
	background: #e8f1fb;
	color: #2b6cb0;
}
.src-arxiv {
	background: #f3eefb;
	color: #6b46c1;
}
.feed-date {
	font-size: 21rpx;
	color: #8fa09c;
}
.feed-card-actions {
	margin-left: auto;
}
.icon-btn {
	padding: 6rpx;
}
.feed-title {
	display: block;
	font-size: 29rpx;
	font-weight: 600;
	color: #1e2d2a;
	line-height: 1.5;
	margin-top: 14rpx;
}
.feed-authors {
	display: block;
	font-size: 23rpx;
	color: #4a90c2;
	margin-top: 8rpx;
}
.feed-abstract {
	display: block;
	font-size: 23rpx;
	color: #556763;
	line-height: 1.65;
	margin-top: 8rpx;
}
.feed-tags {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
	margin-top: 16rpx;
}
.feed-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-top: 18rpx;
	padding-top: 14rpx;
	border-top: 1rpx solid #f0f5f3;
}
.feed-read {
	display: flex;
	align-items: center;
	gap: 6rpx;
	font-size: 21rpx;
	color: #8fa09c;
}
.feed-foot-right {
	display: flex;
	align-items: center;
	gap: 18rpx;
	min-width: 0;
}
.feed-journal {
	font-size: 21rpx;
	color: #a7b5b1;
	max-width: 360rpx;
}
.feed-link {
	display: flex;
	align-items: center;
	gap: 4rpx;
	font-size: 21rpx;
	color: #1d9c8c;
	flex-shrink: 0;
}
.load-more {
	text-align: center;
	padding: 28rpx;
	font-size: 24rpx;
	color: #8fa09c;
}

/* 弹层通用 */
.modal-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 28rpx 30rpx 18rpx;
	border-bottom: 1rpx solid #eef3f2;
}
.modal-title {
	font-size: 30rpx;
	font-weight: 700;
	color: #1e2d2a;
}
.modal-close {
	width: 56rpx;
	height: 56rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.subs-panel {
	width: 680rpx;
	max-width: 92vw;
	max-height: 82vh;
	display: flex;
	flex-direction: column;
}
.subs-body {
	flex: 1;
	padding: 24rpx 30rpx;
	max-height: 60vh;
}
.subs-add {
	display: flex;
	gap: 14rpx;
}
.subs-input {
	flex: 1;
	height: 76rpx;
	background: #f5faf8;
	border: 1rpx solid #e4eeeb;
	border-radius: 12rpx;
	padding: 0 20rpx;
	font-size: 25rpx;
}
.subs-add-btn {
	height: 76rpx;
	padding: 0 34rpx;
	font-size: 26rpx;
}
.subs-sync {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	height: 72rpx;
	margin: 18rpx 0 8rpx;
	border-radius: 12rpx;
	background: #e3f5f1;
	color: #1d9c8c;
	font-size: 24rpx;
	font-weight: 600;
}
.subs-empty {
	text-align: center;
	color: #8fa09c;
	font-size: 23rpx;
	padding: 40rpx 0;
}
.subs-item {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 22rpx 0;
	border-bottom: 1rpx solid #f2f6f5;
}
.subs-info {
	flex: 1;
	min-width: 0;
}
.subs-name {
	display: block;
	font-size: 27rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.subs-meta {
	display: block;
	font-size: 21rpx;
	color: #9aa8a4;
	margin-top: 6rpx;
}
.subs-ops {
	display: flex;
	align-items: center;
	gap: 22rpx;
}
.subs-switch {
	width: 76rpx;
	height: 42rpx;
	border-radius: 999rpx;
	background: #d8e2df;
	position: relative;
	transition: background 0.2s;
}
.subs-switch.is-on {
	background: #2fb8a6;
}
.subs-switch-dot {
	position: absolute;
	top: 4rpx;
	left: 4rpx;
	width: 34rpx;
	height: 34rpx;
	border-radius: 50%;
	background: #fff;
	transition: transform 0.2s;
	box-shadow: 0 2rpx 6rpx rgba(0, 0, 0, 0.18);
}
.subs-switch.is-on .subs-switch-dot {
	transform: translateX(34rpx);
}
.subs-del {
	padding: 8rpx;
}
.subs-foot {
	padding: 16rpx 30rpx 26rpx;
	border-top: 1rpx solid #eef3f2;
}
.subs-tip {
	font-size: 21rpx;
	color: #a7b5b1;
}

/* 详情弹层 */
.detail-panel {
	width: 760rpx;
	max-width: 94vw;
	max-height: 88vh;
	display: flex;
	flex-direction: column;
}
.detail-body {
	flex: 1;
	padding: 26rpx 30rpx;
	max-height: 62vh;
}
.detail-source-row {
	display: flex;
	align-items: center;
	gap: 14rpx;
	flex-wrap: wrap;
}
.detail-date {
	font-size: 22rpx;
	color: #8fa09c;
}
.detail-doi {
	font-size: 20rpx;
	color: #a7b5b1;
}
.detail-title {
	display: block;
	font-size: 32rpx;
	font-weight: 700;
	color: #1e2d2a;
	line-height: 1.5;
	margin-top: 18rpx;
}
.detail-authors {
	display: block;
	font-size: 24rpx;
	color: #4a90c2;
	margin-top: 12rpx;
}
.detail-journal {
	display: block;
	font-size: 23rpx;
	color: #7a8b87;
	margin-top: 6rpx;
}
.detail-tags {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
	margin-top: 18rpx;
}
.detail-section {
	margin-top: 26rpx;
}
.detail-h {
	font-size: 26rpx;
	font-weight: 700;
	color: #1e2d2a;
	margin-bottom: 12rpx;
	display: block;
}
.detail-abstract {
	font-size: 24rpx;
	color: #44544f;
	line-height: 1.8;
}
.ai-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 12rpx;
}
.ai-regen {
	display: flex;
	align-items: center;
	gap: 6rpx;
	font-size: 22rpx;
	color: #1d9c8c;
	padding: 6rpx 14rpx;
	border-radius: 999rpx;
	background: #e3f5f1;
}
.ai-loading {
	display: flex;
	align-items: center;
	gap: 14rpx;
	font-size: 23rpx;
	color: #7a8b87;
	padding: 20rpx 0;
}
.ai-content {
	font-size: 24rpx;
	color: #33443f;
	line-height: 1.85;
	white-space: pre-wrap;
	background: #f7fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 14rpx;
	padding: 22rpx;
}
.ai-empty {
	font-size: 22rpx;
	color: #9aa8a4;
	line-height: 1.7;
	background: #f7fbfa;
	border-radius: 12rpx;
	padding: 18rpx 20rpx;
}
.detail-foot {
	display: flex;
	gap: 14rpx;
	padding: 18rpx 30rpx 26rpx;
	border-top: 1rpx solid #eef3f2;
}
.detail-btn {
	flex: 1;
	height: 76rpx;
	font-size: 24rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 6rpx;
}
.detail-btn--primary {
	flex: 1.4;
}

@media (min-width: 900px) {
	.feed-hero {
		flex-wrap: nowrap;
	}
	.hero-actions {
		flex-direction: row;
		min-width: 0;
	}
	.hero-fetch,
	.hero-manage {
		padding: 0 28px;
	}
}
</style>
