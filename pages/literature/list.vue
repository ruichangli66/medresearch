<template>
	<mr-layout title="文献库" subtitle="上传论文，自动提取方法、数据与统计证据">
		<!-- 搜索 -->
		<view class="mr-card search-card">
			<view class="search-box">
				<mr-icon name="search" :size="18" color="#8fa09c" />
				<input
					v-model="keyword"
					class="search-input"
					placeholder="搜索标题 / 作者 / 关键词 / 摘要"
					confirm-type="search"
					@confirm="reload"
				/>
				<view v-if="keyword" class="search-clear" @click="clearKeyword">
					<mr-icon name="close" :size="15" color="#8fa09c" />
				</view>
			</view>
			<view class="search-btn" @click="reload">搜索</view>
		</view>

		<!-- 分类筛选 -->
		<scroll-view scroll-x class="chip-scroll" :show-scrollbar="false">
			<view
				v-for="c in categories"
				:key="c"
				class="chip"
				:class="{ 'is-active': category === c }"
				@click="selectCategory(c)"
			>
				{{ c }}
			</view>
			<view class="chip" :class="{ 'is-active': onlyFavorite }" @click="toggleFavoriteFilter">
				<mr-icon name="star" :size="14" :color="onlyFavorite ? '#fff' : '#d9932b'" />
				<text style="margin-left:6rpx">收藏</text>
			</view>
		</scroll-view>

		<!-- 列表 -->
		<view v-if="loading && !list.length" class="mr-card">
			<view v-for="i in 3" :key="i" class="skeleton-row">
				<view class="mr-skeleton" style="height:30rpx;width:70%;margin-bottom:16rpx" />
				<view class="mr-skeleton" style="height:22rpx;width:100%;margin-bottom:10rpx" />
				<view class="mr-skeleton" style="height:22rpx;width:85%" />
			</view>
		</view>

		<mr-empty
			v-else-if="!list.length"
			icon="book"
			title="文献库还是空的"
			desc="上传一篇医学论文 PDF，平台会自动解析研究方法、实验数据、统计方法与原文证据。"
			action-text="上传第一篇论文"
			@action="goUpload"
		/>

		<view v-else>
			<view
				v-for="item in list"
				:key="item._id"
				class="mr-card lit-card mr-card--clickable"
				@click="openDetail(item)"
			>
				<view class="lit-head">
					<text class="lit-title mr-ellipsis-2">{{ item.title || '未命名文献' }}</text>
					<view class="lit-star" @click.stop="toggleFav(item)">
						<mr-icon :name="item.favorite ? 'star' : 'star'" :size="20" :color="item.favorite ? '#e8b339' : '#cdd8d4'" />
					</view>
				</view>
				<text v-if="authorsText(item)" class="lit-authors mr-ellipsis">{{ authorsText(item) }}</text>
				<text v-if="item.abstract" class="lit-abstract mr-ellipsis-2">{{ item.abstract }}</text>

				<view class="lit-tags">
					<text v-if="item.category" class="mr-tag mr-tag--blue">{{ item.category }}</text>
					<text v-if="item.year" class="mr-tag mr-tag--gray">{{ item.year }}</text>
					<text v-if="item.journal" class="mr-tag mr-tag--gray mr-ellipsis" style="max-width:320rpx">{{ item.journal }}</text>
					<text v-for="t in (item.tags || []).slice(0, 3)" :key="t" class="mr-tag">{{ t }}</text>
				</view>

				<view class="lit-foot">
					<view class="lit-status" :class="'st-' + item.parse_status">
						<view v-if="item.parse_status === 'processing' || item.parse_status === 'pending'" class="mr-spinner" style="width:24rpx;height:24rpx;border-width:3rpx" />
						<mr-icon v-else-if="item.parse_status === 'completed'" name="checkCircle" :size="15" color="#3fa97a" />
						<mr-icon v-else-if="item.parse_status === 'ai_degraded'" name="alert" :size="15" color="#d99a2b" />
						<mr-icon v-else-if="item.parse_status === 'failed'" name="alert" :size="15" color="#d96557" />
						<text>{{ statusLabel(item) }}</text>
					</view>
					<text class="lit-time">{{ formatRelative(item.updated_at || item.created_at) }}</text>
				</view>
			</view>

			<view class="load-more" @click="loadMore">
				<text v-if="loadingMore">加载中…</text>
				<text v-else-if="hasMore">加载更多</text>
				<text v-else>— 已加载全部 —</text>
			</view>
		</view>

		<!-- 浮动上传按钮 -->
		<view class="fab" @click="goUpload">
			<mr-icon name="plus" :size="26" color="#fff" :stroke-width="2.4" />
			<text class="fab-text">上传论文</text>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onShow, onReachBottom } from '@dcloudio/uni-app'
import { literatureApi } from '@/api/literature'
import { LITERATURE_CATEGORIES } from '@/utils/constants'
import { formatRelative } from '@/utils/format'
import { storage } from '@/utils/storage'

const categories = ['全部', ...LITERATURE_CATEGORIES]
const keyword = ref('')
const category = ref('全部')
const onlyFavorite = ref(false)
const list = ref([])
const page = ref(1)
const pageSize = 10
const total = ref(0)
const loading = ref(false)
const loadingMore = ref(false)

const hasMore = computed(() => list.value.length < total.value)

function authorsText(item) {
	if (Array.isArray(item.authors) && item.authors.length) return item.authors.join('、')
	return ''
}
function statusLabel(item) {
	const map = { pending: '排队解析中', processing: 'AI 解析中', completed: '已完成解析', ai_degraded: '已解析·AI待配置', failed: '解析失败' }
	return map[item.parse_status] || '未解析'
}

async function load(reset = false) {
	if (reset) {
		page.value = 1
		list.value = []
	}
	loading.value = true
	try {
		const params = { page: page.value, pageSize, keyword: keyword.value.trim() }
		if (category.value !== '全部') params.category = category.value
		if (onlyFavorite.value) params.favorite = true
		const res = await literatureApi.list(params)
		const rows = res?.list || res?.data || (Array.isArray(res) ? res : [])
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
function clearKeyword() {
	keyword.value = ''
	load(true)
}
function selectCategory(c) {
	category.value = c
	load(true)
}
function toggleFavoriteFilter() {
	onlyFavorite.value = !onlyFavorite.value
	load(true)
}

async function toggleFav(item) {
	const next = !item.favorite
	try {
		await literatureApi.toggleFavorite(item._id, next)
		item.favorite = next
	} catch (e) {}
}

function openDetail(item) {
	uni.navigateTo({ url: `/pages/literature/detail?id=${item._id}` })
}
function goUpload() {
	uni.navigateTo({ url: '/pages/literature/upload' })
}

onShow(() => {
	// 接收知识库分类/标签跳转带来的一次性筛选
	const pending = storage.get('lit_list_filter', null)
	if (pending) {
		if (pending.category) category.value = pending.category
		if (pending.keyword) keyword.value = pending.keyword
		if (pending.favorite) onlyFavorite.value = true
		storage.remove('lit_list_filter')
	}
	load(true)
})
onReachBottom(() => loadMore())
</script>

<style lang="scss" scoped>
.search-card {
	display: flex;
	align-items: center;
	padding: 20rpx 24rpx;
}
.search-box {
	flex: 1;
	display: flex;
	align-items: center;
	height: 72rpx;
	background: #f5faf8;
	border: 1rpx solid #e4eeeb;
	border-radius: 14rpx;
	padding: 0 20rpx;
}
.search-input {
	flex: 1;
	font-size: 26rpx;
	margin-left: 12rpx;
	color: #1e2d2a;
}
.search-clear {
	width: 40rpx;
	height: 40rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.search-btn {
	margin-left: 16rpx;
	height: 72rpx;
	padding: 0 32rpx;
	border-radius: 14rpx;
	background: #2fb8a6;
	color: #fff;
	font-size: 26rpx;
	display: flex;
	align-items: center;
}
.chip-scroll {
	white-space: nowrap;
	margin: 4rpx 0 20rpx;
}
.chip {
	display: inline-flex;
	align-items: center;
	height: 62rpx;
	padding: 0 26rpx;
	margin-right: 14rpx;
	border-radius: 999rpx;
	background: #fff;
	border: 1rpx solid #e4eeeb;
	font-size: 24rpx;
	color: #556763;
}
.chip.is-active {
	background: #e3f5f1;
	border-color: #2fb8a6;
	color: #1d9c8c;
	font-weight: 600;
}
.skeleton-row {
	padding: 12rpx 0;
}
.lit-card {
	padding: 28rpx;
}
.lit-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
}
.lit-title {
	flex: 1;
	font-size: 30rpx;
	font-weight: 600;
	color: #1e2d2a;
	line-height: 1.5;
	margin-right: 16rpx;
}
.lit-star {
	padding: 4rpx;
}
.lit-authors {
	display: block;
	font-size: 24rpx;
	color: #4a90c2;
	margin-top: 10rpx;
}
.lit-abstract {
	display: block;
	font-size: 24rpx;
	color: #556763;
	line-height: 1.65;
	margin-top: 10rpx;
}
.lit-tags {
	display: flex;
	flex-wrap: wrap;
	margin-top: 16rpx;
}
.lit-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-top: 18rpx;
	padding-top: 16rpx;
	border-top: 1rpx solid #f0f5f3;
}
.lit-status {
	display: flex;
	align-items: center;
	font-size: 22rpx;
	color: #8fa09c;
}
.lit-status text {
	margin-left: 8rpx;
}
.st-completed { color: #3fa97a; }
.st-ai_degraded { color: #d99a2b; }
.st-failed { color: #d96557; }
.st-processing, .st-pending { color: #1d9c8c; }
.lit-time {
	font-size: 21rpx;
	color: #a7b5b1;
}
.load-more {
	text-align: center;
	padding: 28rpx;
	font-size: 24rpx;
	color: #8fa09c;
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
	.fab {
		bottom: 48px;
		right: 48px;
	}
}
</style>
