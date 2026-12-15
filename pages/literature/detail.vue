<template>
	<mr-layout title="文献解析" :subtitle="literature?.title ? '' : '结构化提取研究方法、数据与统计证据'">
		<!-- 加载骨架 -->
		<view v-if="loading && !literature" class="mr-card">
			<view class="mr-skeleton" style="height:36rpx;width:80%;margin-bottom:20rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:100%;margin-bottom:12rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:90%;margin-bottom:12rpx" />
			<view class="mr-skeleton" style="height:24rpx;width:70%" />
		</view>

		<mr-empty v-else-if="!literature" icon="book" title="未找到该文献" desc="它可能已被删除，或链接有误。" action-text="返回文献库" @action="goList" />

		<template v-else>
			<!-- 文献头信息 -->
			<view class="mr-card">
				<view class="lit-head-row">
					<text class="lit-title">{{ literature.title || '未命名文献' }}</text>
					<view class="lit-actions">
						<view class="icon-btn" @click="toggleFav">
							<mr-icon name="star" :size="20" :color="literature.favorite ? '#e8b339' : '#cdd8d4'" />
						</view>
						<view class="icon-btn" @click="askAi">
							<mr-icon name="sparkles" :size="20" color="#1d9c8c" />
						</view>
						<view class="icon-btn" @click="removeLit">
							<mr-icon name="trash" :size="19" color="#d96557" />
						</view>
					</view>
				</view>
				<text v-if="authors" class="lit-authors">{{ authors }}</text>
				<view class="lit-meta">
					<text v-if="literature.journal" class="mr-tag mr-tag--blue">{{ literature.journal }}</text>
					<text v-if="literature.year" class="mr-tag mr-tag--gray">{{ literature.year }}</text>
					<text v-if="literature.doi" class="mr-tag mr-tag--gray">DOI: {{ literature.doi }}</text>
					<text v-if="literature.page_count" class="mr-tag mr-tag--gray">{{ literature.page_count }} 页</text>
				</view>
				<text v-if="literature.abstract" class="lit-abstract">{{ literature.abstract }}</text>
				<view class="lit-kw-block">
					<view class="kw-head">
						<text class="kw-title">关键词</text>
						<view class="kw-extract" :class="{ 'is-loading': extracting }" @click="extractKeywords">
							<mr-icon name="refresh" :size="13" color="#1d9c8c" />
							<text>{{ extracting ? '提取中…' : (literature.keywords?.length ? '重新提取' : '提取关键词') }}</text>
						</view>
					</view>
					<view v-if="literature.keywords?.length" class="lit-keywords">
						<text v-for="k in literature.keywords" :key="k" class="mr-tag">{{ k }}</text>
					</view>
					<text v-else class="kw-empty">尚未提取关键词，点击右上角按钮，可基于标题、摘要与正文自动提取。</text>
				</view>
			</view>

			<!-- AI 降级提示：文本/规则解析已完成，仅 AI 结构化因未配置 Key / AI 异常跳过 -->
			<view v-if="literature.parse_status === 'ai_degraded'" class="degraded-banner">
				<mr-icon name="alert" :size="16" color="#b97a16" />
				<view class="degraded-body">
					<text class="degraded-text">正文与关键词已解析完成；AI 深度结构化（研究方法、数据提取等）需在「我的 → API 配置」填入有效的 DeepSeek Key 后，重新解析即可启用。</text>
					<view class="degraded-actions">
						<view class="mr-btn mr-btn-primary degraded-retry" :class="{ disabled: reparsing }" @click="retryParse">
							<view v-if="reparsing" class="mr-spinner" style="width:26rpx;height:26rpx;border-width:3rpx;border-color:rgba(255,255,255,.4);border-top-color:#fff"></view>
							<text>{{ reparsing ? '正在重新解析…' : '重新解析（用我的 Key 跑 AI 结构化）' }}</text>
						</view>
					</view>
				</view>
			</view>

			<!-- 解析状态（仅未完成时展示进度；completed / ai_degraded 不展示） -->
			<view v-if="!isParseDone(literature.parse_status)" class="mr-card">
				<view class="mr-section-title">解析状态</view>
				<mr-task-progress
					v-if="taskLike"
					:task="taskLike"
					:show-actions="false"
				/>
				<view v-else class="parse-waiting">
					<view class="mr-spinner" />
					<text>正在准备解析任务…</text>
				</view>
				<text v-if="literature.parse_status === 'failed' && literature.error_message" class="parse-error">
					{{ literature.error_message }}
				</text>
				<view v-if="literature.parse_status === 'failed'" class="mr-btn mr-btn-primary retry-btn" @click="retryParse">
					重新解析
				</view>
			</view>

			<!-- 解析完成：板块导航 + 内容 -->
			<template v-if="content">
				<scroll-view scroll-x class="section-tabs" :show-scrollbar="false">
					<view
						v-for="s in sections"
						:key="s.key"
						class="section-tab"
						:class="{ 'is-active': activeSection === s.key }"
						@click="activeSection = s.key"
					>
						<mr-icon :name="s.icon" :size="15" :color="activeSection === s.key ? '#fff' : '#556763'" />
						<text>{{ s.title }}</text>
					</view>
				</scroll-view>

				<!-- A 基本信息 -->
				<view v-if="activeSection === 'basic'" class="mr-card">
					<view class="mr-section-title">A · 基本信息</view>
					<kv-list :obj="content.basic" :labels="basicLabels" />
				</view>

				<!-- B 背景与目的 -->
				<view v-if="activeSection === 'background'" class="mr-card">
					<view class="mr-section-title">B · 研究背景与目的</view>
					<kv-list :obj="content.background" :labels="backgroundLabels" />
				</view>

				<!-- C 研究方法 -->
				<view v-if="activeSection === 'methods'" class="mr-card">
					<view class="mr-section-title">C · 研究方法</view>
					<kv-list :obj="content.methods" :labels="methodsLabels" />
				</view>

				<!-- D 实验数据 -->
				<view v-if="activeSection === 'data'" class="mr-card">
					<view class="mr-section-title">D · 实验数据与指标</view>
					<kv-list :obj="dataSummary" :labels="dataLabels" />
					<view v-if="metrics.length" class="metric-list">
						<view v-for="(m, i) in metrics" :key="i" class="metric-card">
							<view class="metric-head">
								<text class="metric-name">{{ m.indicator || m.name || '指标' }}</text>
								<text v-if="m.group" class="mr-tag mr-tag--blue">{{ m.group }}</text>
							</view>
							<text v-if="m.value || m.rawExpression" class="metric-value">{{ m.value || m.rawExpression }}</text>
							<text v-if="m.page" class="metric-page">原文第 {{ m.page }} 页</text>
						</view>
					</view>
				</view>

				<!-- E 统计方法 -->
				<view v-if="activeSection === 'stats'" class="mr-card">
					<view class="mr-section-title">E · 统计方法分析</view>
					<view v-if="!stats.length" class="empty-inline">未提取到明确的统计方法描述</view>
					<view v-for="(s, i) in stats" :key="i" class="stat-card">
						<view class="stat-head">
							<text class="stat-method">{{ s.method || s.name || '统计方法' }}</text>
							<text v-if="s.page" class="mr-tag mr-tag--gray">P{{ s.page }}</text>
						</view>
						<kv-list :obj="s" :labels="statLabels" compact />
					</view>
				</view>

				<!-- F 结果与结论 -->
				<view v-if="activeSection === 'results'" class="mr-card">
					<view class="mr-section-title">F · 研究结果与结论</view>
					<kv-list :obj="content.results" :labels="resultsLabels" />
				</view>

				<!-- G 讨论 -->
				<view v-if="activeSection === 'discussion'" class="mr-card">
					<view class="mr-section-title">G · 讨论与机制</view>
					<kv-list :obj="content.discussion" :labels="discussionLabels" />
				</view>

				<!-- H 批判性分析 -->
				<view v-if="activeSection === 'critique'" class="mr-card">
					<view class="mr-section-title">H · 批判性分析</view>
					<kv-list :obj="content.critique" :labels="critiqueLabels" />
				</view>

				<!-- I 原文溯源 -->
				<view v-if="activeSection === 'evidence'" class="mr-card">
					<view class="mr-section-title">I · 原文溯源与提取说明</view>
					<view v-if="evidence.length" class="evidence-list">
						<view v-for="(e, i) in evidence" :key="i" class="evidence-card">
							<view class="evidence-head">
								<mr-icon name="link" :size="15" color="#1d9c8c" />
								<text class="evidence-claim">{{ e.claim || e.point || '证据' }}</text>
								<text v-if="e.page" class="mr-tag mr-tag--gray">P{{ e.page }}</text>
							</view>
							<text v-if="e.quote || e.text" class="evidence-quote">“{{ e.quote || e.text }}”</text>
							<text v-if="e.section" class="evidence-section">章节：{{ e.section }}</text>
						</view>
					</view>
					<view v-else class="empty-inline">本次解析未保留逐条证据片段（可在后续版本增强溯源粒度）。</view>
					<view v-if="notes" class="notes-box">
						<text class="notes-title">提取说明</text>
						<text class="notes-text">{{ notes }}</text>
					</view>
					<view class="chunk-meta">
						<text>文本块 {{ chunkCount }} 个 · 总字符 {{ content.total_chars || '—' }} · 送入模型 {{ content.used_chars || '—' }} 字符</text>
					</view>
				</view>
			</template>
		</template>
	</mr-layout>
</template>

<script setup>
import { ref, computed, h, onBeforeUnmount } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { parserApi } from '@/api/parser'
import { literatureApi } from '@/api/literature'
import { LITERATURE_SECTIONS } from '@/utils/constants'

// 轻量键值渲染组件（内联定义，避免额外文件）
const KvList = {
	props: { obj: { type: Object, default: () => ({}) }, labels: { type: Object, default: () => ({}) }, compact: Boolean },
	setup(props) {
		const labelOf = (k) => props.labels[k] || prettify(k)
		function prettify(k) {
			return String(k).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/[_-]/g, ' ')
		}
		function isEmpty(v) {
			if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return true
			if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return true
			return false
		}
		function renderValue(v) {
			if (Array.isArray(v)) {
				if (!v.length) return null
				if (v.every((x) => ['string', 'number'].includes(typeof x))) {
					return h('view', { class: 'kv-tags' }, v.map((x) => h('text', { class: 'mr-tag' }, String(x))))
				}
				return h('view', { class: 'kv-sub-list' }, v.map((item, i) =>
					h('view', { class: 'kv-sub-card', key: i }, [
						h('view', { class: 'kv-sub-title' }, `条目 ${i + 1}`),
						...Object.entries(item).filter(([, val]) => !isEmpty(val)).map(([k, val]) =>
							h('view', { class: 'kv-row' }, [
								h('text', { class: 'kv-key' }, labelOf(k)),
								h('view', { class: 'kv-val' }, renderValue(val))
							])
						)
					])
				))
			}
			if (typeof v === 'object' && v !== null) {
				return h('view', { class: 'kv-sub-list' }, Object.entries(v).filter(([, val]) => !isEmpty(val)).map(([k, val]) =>
					h('view', { class: 'kv-row', key: k }, [
						h('text', { class: 'kv-key' }, labelOf(k)),
						h('view', { class: 'kv-val' }, renderValue(val))
					])
				))
			}
			return h('text', { class: 'kv-text' }, String(v))
		}
		return () => {
			const entries = Object.entries(props.obj || {}).filter(([, v]) => !isEmpty(v))
			if (!entries.length) return h('view', { class: 'empty-inline' }, '未提取到该板块内容')
			return h('view', { class: props.compact ? 'kv-list kv-list--compact' : 'kv-list' },
				entries.map(([k, v]) => h('view', { class: 'kv-row', key: k }, [
					h('text', { class: 'kv-key' }, labelOf(k)),
					h('view', { class: 'kv-val' }, renderValue(v))
				]))
			)
		}
	}
}

const sections = LITERATURE_SECTIONS
const activeSection = ref('basic')
const loading = ref(true)
const literature = ref(null)
const content = ref(null)
const chunkCount = ref(0)
const taskLike = ref(null)
const reparsing = ref(false)
let pollTimer = null
let litId = ''

const authors = computed(() => (literature.value?.authors || []).join('、'))
const metrics = computed(() => content.value?.data?.metrics || [])
const stats = computed(() => content.value?.stats || [])
const evidence = computed(() => content.value?.evidence || [])
const notes = computed(() => {
	const n = content.value?.extraction_notes
	return Array.isArray(n) ? n.join('\n') : n || ''
})
const dataSummary = computed(() => {
	const d = content.value?.data || {}
	return { totalSampleSize: d.totalSampleSize, primaryIndicators: d.primaryIndicators }
})

const basicLabels = {
	title: '标题', authors: '作者', journal: '期刊/会议', year: '发表年份', doi: 'DOI',
	abstract: '摘要', keywords: '关键词', field: '研究领域', publicationType: '文献类型'
}
const backgroundLabels = {
	researchQuestion: '研究问题', problem: '研究问题', known: '已知背景', gap: '研究缺口',
	hypothesis: '研究假设', significance: '研究意义', motivation: '研究动机', objectives: '研究目的'
}
const methodsLabels = {
	studyType: '研究类型', design: '研究设计', population: '研究对象',
	inclusionCriteria: '纳入标准', exclusionCriteria: '排除标准', sampleSize: '样本量',
	grouping: '分组方式', dataSource: '数据来源', indicators: '主要指标',
	statisticalMethods: '统计方法', methodSummary: '方法概述', ethics: '伦理审批',
	recruitment: '招募方式', followUp: '随访方式'
}
const dataLabels = { totalSampleSize: '总样本量', primaryIndicators: '主要指标' }
const statLabels = {
	method: '统计方法', variables: '变量', statistic: '统计量', pValue: 'P 值',
	ci: '置信区间', whyUsed: '选用理由', assumptions: '前提条件', page: '页码',
	result: '结果', effectSize: '效应量'
}
const resultsLabels = {
	mainFindings: '主要发现', keyFindings: '主要发现', secondaryFindings: '次要发现',
	chartConclusions: '图表结论', conclusion: '研究结论', summary: '结果概述'
}
const discussionLabels = {
	mechanism: '机制解释', comparison: '与前人研究比较', innovation: '创新点',
	implications: '研究启示', limitations: '讨论中的局限'
}
// 解析终态：completed（AI 完整）与 ai_degraded（文本/规则完成，AI 未配置 Key 降级）都算完成
function isParseDone(status) {
	return status === 'completed' || status === 'ai_degraded'
}
const critiqueLabels = {
	authorDisclosedLimitations: '作者自述局限', aiPotentialLimitations: 'AI 识别局限',
	biasRisks: '偏倚风险', reproducibility: '可复现性', generalizability: '外推性',
	evidenceQuality: '证据质量', conflictsOfInterest: '利益冲突'
}

async function load() {
	try {
		const res = await parserApi.getResult(litId)
		literature.value = res.literature
		content.value = res.content
		chunkCount.value = res.chunkCount || 0
		if (isParseDone(literature.value?.parse_status)) {
			stopPolling()
		} else if (['pending', 'processing'].includes(literature.value?.parse_status)) {
			startPolling()
		}
	} catch (e) {
		literature.value = null
	} finally {
		loading.value = false
	}
}

function startPolling() {
	stopPolling()
	taskLike.value = { status: 'processing', progress: literature.value?.parse_progress || 0, current_step: 'AI 正在解析论文…' }
	pollTimer = setInterval(async () => {
		try {
			const res = await parserApi.getResult(litId)
			literature.value = res.literature
			content.value = res.content
			if (literature.value?.parse_status === 'completed') {
				taskLike.value = { status: 'completed', progress: 100, current_step: '解析完成' }
				stopPolling()
			} else if (literature.value?.parse_status === 'ai_degraded') {
				taskLike.value = { status: 'completed', progress: 100, current_step: '文本解析完成（AI 结构化待配置 Key）' }
				stopPolling()
			} else if (literature.value?.parse_status === 'failed') {
				taskLike.value = { status: 'failed', progress: 0, current_step: '解析失败', error_message: literature.value.error_message }
				stopPolling()
			} else {
				taskLike.value = { status: 'processing', progress: literature.value?.parse_progress || 0, current_step: 'AI 正在解析论文…' }
			}
		} catch (e) {}
	}, 3500)
}
function stopPolling() {
	if (pollTimer) {
		clearInterval(pollTimer)
		pollTimer = null
	}
}

const extracting = ref(false)
async function extractKeywords() {
	if (extracting.value) return
	extracting.value = true
	try {
		const res = await literatureApi.extractKeywords(litId)
		if (res?.keywords?.length) {
			literature.value = { ...literature.value, keywords: res.keywords }
			uni.showToast({ title: `已提取 ${res.keywords.length} 个关键词`, icon: 'none' })
		} else {
			uni.showToast({ title: '未能提取到关键词，请确认已解析正文', icon: 'none' })
		}
	} catch (e) {
		uni.showModal({ title: '关键词提取失败', content: e?.message || '请确认已登录且云端服务空间已关联。', showCancel: false })
	} finally {
		extracting.value = false
	}
}
async function toggleFav() {
	const next = !literature.value.favorite
	try {
		await literatureApi.toggleFavorite(litId, next)
		literature.value.favorite = next
	} catch (e) {}
}
async function removeLit() {
	const ok = await new Promise((resolve) => {
		uni.showModal({ title: '删除文献', content: '将同时删除其解析结果与文本块，且不可恢复，确定删除吗？', success: (r) => resolve(r.confirm) })
	})
	if (!ok) return
	try {
		await literatureApi.remove(litId)
		uni.showToast({ title: '已删除', icon: 'none' })
		setTimeout(() => uni.navigateBack(), 500)
	} catch (e) {}
}
async function retryParse() {
	if (reparsing.value) return
	reparsing.value = true
	try {
		// 详情页只持有 literatureId，由后端按文献找到本人最近的解析任务并重跑
		await parserApi.reparse(litId)
		uni.showToast({ title: '已重新提交，AI 结构化解析中…', icon: 'none', duration: 2200 })
		// 立即把界面切到解析中并开始轮询，完成后自动刷新板块内容
		literature.value = { ...literature.value, parse_status: 'pending', parse_progress: 0 }
		startPolling()
	} catch (e) {
		uni.showModal({
			title: '重新解析失败',
			content: e?.message || '请确认已登录、云端服务空间已连接，且已在「我的 → API 配置」填写有效的 DeepSeek Key。',
			showCancel: false
		})
	} finally {
		reparsing.value = false
	}
}
function askAi() {
	uni.navigateTo({ url: `/pages/assistant/chat?literatureId=${litId}` })
}
function goList() {
	uni.redirectTo({ url: '/pages/literature/list' })
}

onLoad((options) => {
	litId = options.id || ''
	if (litId) load()
	else loading.value = false
})
onBeforeUnmount(stopPolling)
</script>

<style lang="scss" scoped>
.lit-head-row {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
}
.lit-title {
	flex: 1;
	font-size: 34rpx;
	font-weight: 700;
	color: #1e2d2a;
	line-height: 1.5;
	margin-right: 16rpx;
}
.lit-actions {
	display: flex;
	gap: 8rpx;
}
.icon-btn {
	width: 64rpx;
	height: 64rpx;
	border-radius: 14rpx;
	background: #f5faf8;
	display: flex;
	align-items: center;
	justify-content: center;
}
.lit-authors {
	display: block;
	font-size: 25rpx;
	color: #4a90c2;
	margin-top: 14rpx;
}
.lit-meta {
	display: flex;
	flex-wrap: wrap;
	margin-top: 16rpx;
}
.lit-abstract {
	display: block;
	font-size: 25rpx;
	color: #556763;
	line-height: 1.75;
	margin-top: 18rpx;
}
.lit-keywords {
	display: flex;
	flex-wrap: wrap;
	margin-top: 16rpx;
}
.lit-kw-block { margin-top: 18rpx; }
.kw-head { display: flex; align-items: center; justify-content: space-between; }
.kw-title { font-size: 24rpx; font-weight: 600; color: #3a4d49; }
.kw-extract { display: inline-flex; align-items: center; height: 48rpx; padding: 0 18rpx; border-radius: 999rpx; background: #e3f5f1; font-size: 21rpx; color: #147a6e; }
.kw-extract text { margin-left: 6rpx; }
.kw-extract.is-loading { opacity: .6; }
.kw-empty { display: block; margin-top: 12rpx; font-size: 21rpx; color: #a7b5b1; line-height: 1.6; }
.parse-waiting {
	display: flex;
	align-items: center;
	gap: 16rpx;
	color: #556763;
	font-size: 25rpx;
	padding: 12rpx 0;
}
.parse-error {
	display: block;
	margin-top: 16rpx;
	color: #d96557;
	font-size: 23rpx;
	line-height: 1.6;
}
.degraded-banner {
	display: flex;
	align-items: flex-start;
	gap: 14rpx;
	margin: 20rpx 24rpx 0;
	padding: 18rpx 22rpx;
	background: #fdf6e7;
	border: 1rpx solid #ecd9a8;
	border-radius: 16rpx;
}
.degraded-banner .mr-icon {
	flex-shrink: 0;
	margin-top: 2rpx;
}
.degraded-body {
	flex: 1;
	min-width: 0;
}
.degraded-text {
	display: block;
	color: #8a5a12;
	font-size: 23rpx;
	line-height: 1.6;
}
.degraded-actions {
	margin-top: 16rpx;
}
.degraded-retry {
	display: inline-flex;
	align-items: center;
	gap: 10rpx;
	padding: 0 28rpx;
	height: 72rpx;
	font-size: 25rpx;
}
.degraded-retry.disabled {
	opacity: 0.7;
	pointer-events: none;
}
.retry-btn {
	margin-top: 20rpx;
}
.section-tabs {
	white-space: nowrap;
	margin-bottom: 20rpx;
}
.section-tab {
	display: inline-flex;
	align-items: center;
	height: 66rpx;
	padding: 0 26rpx;
	margin-right: 14rpx;
	border-radius: 999rpx;
	background: #fff;
	border: 1rpx solid #e4eeeb;
	font-size: 24rpx;
	color: #556763;
}
.section-tab text {
	margin-left: 8rpx;
}
.section-tab.is-active {
	background: #2fb8a6;
	border-color: #2fb8a6;
	color: #fff;
	font-weight: 600;
}
.empty-inline {
	font-size: 24rpx;
	color: #8fa09c;
	padding: 16rpx 0;
}
.metric-list {
	margin-top: 16rpx;
}
.metric-card {
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 16rpx;
	padding: 20rpx 24rpx;
	margin-bottom: 14rpx;
}
.metric-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.metric-name {
	font-size: 26rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.metric-value {
	display: block;
	font-size: 25rpx;
	color: #1d9c8c;
	margin-top: 10rpx;
	font-weight: 500;
}
.metric-page {
	display: block;
	font-size: 21rpx;
	color: #a7b5b1;
	margin-top: 8rpx;
}
.stat-card {
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 16rpx;
	padding: 22rpx 24rpx;
	margin-bottom: 14rpx;
}
.stat-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 12rpx;
}
.stat-method {
	font-size: 27rpx;
	font-weight: 600;
	color: #147a6e;
}
.evidence-list {
	margin-top: 8rpx;
}
.evidence-card {
	background: #f8fbfa;
	border-left: 6rpx solid #2fb8a6;
	border-radius: 12rpx;
	padding: 20rpx 24rpx;
	margin-bottom: 14rpx;
}
.evidence-head {
	display: flex;
	align-items: center;
}
.evidence-claim {
	flex: 1;
	font-size: 25rpx;
	font-weight: 600;
	color: #1e2d2a;
	margin: 0 12rpx;
}
.evidence-quote {
	display: block;
	font-size: 23rpx;
	color: #556763;
	line-height: 1.7;
	margin-top: 12rpx;
	font-style: italic;
}
.evidence-section {
	display: block;
	font-size: 21rpx;
	color: #8fa09c;
	margin-top: 10rpx;
}
.notes-box {
	margin-top: 20rpx;
	padding: 20rpx 24rpx;
	background: #fbf7ee;
	border-radius: 14rpx;
}
.notes-title {
	display: block;
	font-size: 24rpx;
	font-weight: 600;
	color: #d9932b;
	margin-bottom: 8rpx;
}
.notes-text {
	font-size: 22rpx;
	color: #7a6a45;
	line-height: 1.7;
}
.chunk-meta {
	margin-top: 18rpx;
	font-size: 21rpx;
	color: #a7b5b1;
}
</style>

<style lang="scss">
/* KvList 是 render 函数组件，其内部类需全局样式（scoped 无法作用于 h 渲染节点） */
.kv-list {
	display: flex;
	flex-direction: column;
}
.kv-list--compact .kv-row {
	padding: 10rpx 0;
}
.kv-row {
	display: flex;
	padding: 16rpx 0;
	border-bottom: 1rpx solid #f0f5f3;
}
.kv-row:last-child {
	border-bottom: none;
}
.kv-key {
	width: 200rpx;
	flex-shrink: 0;
	font-size: 24rpx;
	color: #8fa09c;
	line-height: 1.6;
}
.kv-val {
	flex: 1;
	min-width: 0;
	font-size: 25rpx;
	color: #1e2d2a;
	line-height: 1.7;
}
.kv-text {
	white-space: pre-wrap;
	word-break: break-word;
}
.kv-tags {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
}
.kv-sub-list {
	display: flex;
	flex-direction: column;
	gap: 12rpx;
}
.kv-sub-card {
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 14rpx;
	padding: 16rpx 20rpx;
}
.kv-sub-title {
	font-size: 22rpx;
	font-weight: 600;
	color: #1d9c8c;
	margin-bottom: 8rpx;
}
.kv-sub-card .kv-row {
	border-bottom: none;
	padding: 6rpx 0;
}
.kv-sub-card .kv-key {
	width: 160rpx;
	font-size: 22rpx;
}
</style>
