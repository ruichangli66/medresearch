<template>
	<mr-layout title="科研报告" subtitle="基于文献、数据与真实统计结果，AI 生成结构化报告并导出">
		<!-- 生成报告 -->
		<view class="mr-card">
			<view class="mr-section-title">生成新报告</view>

			<text class="field-label">① 选择报告模板</text>
			<view class="tpl-list">
				<view
					v-for="t in templates"
					:key="t.id"
					class="tpl-card"
					:class="{ 'is-on': form.type === t.id }"
					@click="form.type = t.id"
				>
					<view class="tpl-radio" :class="{ 'is-on': form.type === t.id }" />
					<view class="tpl-body">
						<text class="tpl-name">{{ t.name }}</text>
						<text class="tpl-desc">{{ t.description }}</text>
						<view class="tpl-sections">
							<text v-for="s in (t.sections || []).slice(0, 4)" :key="s" class="tpl-section">{{ s }}</text>
						</view>
					</view>
				</view>
			</view>

			<text class="field-label">② 选择数据来源（可只选其一或组合）</text>
			<view class="pick-block">
				<text class="pick-label">参考论文（可选）</text>
				<picker mode="selector" :range="literatures" range-key="title" @change="onLitPick">
					<view class="picker-box" :class="{ 'is-placeholder': !form.literatureId }">
						<text class="picker-text mr-ellipsis">{{ selectedLitTitle || '不关联论文' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>
			</view>
			<view class="pick-block">
				<text class="pick-label">数据集（可选）</text>
				<picker mode="selector" :range="datasets" range-key="name" @change="onDsPick">
					<view class="picker-box" :class="{ 'is-placeholder': !form.datasetId }">
						<text class="picker-text mr-ellipsis">{{ selectedDsName || '不关联数据集' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>
			</view>

			<text class="field-label">③ 报告标题（可选，默认自动命名）</text>
			<input class="title-input" v-model="form.title" placeholder="例如：脓毒症预后模型文献精读报告" placeholder-class="ph" maxlength="60" />

			<view class="mr-btn mr-btn-primary gen-btn" :class="{ 'is-disabled': generating }" @click="generate">
				<mr-icon v-if="generating" name="refresh" :size="18" color="#fff" />
				<text>{{ generating ? '报告生成中，可在任务中心查看进度…' : '开始生成报告' }}</text>
			</view>
			<text class="gen-note">报告由服务端 AI 汇总真实文献/数据/统计结果撰写，生成后可在线查看并下载 Markdown（可用浏览器打印为 PDF）。</text>
		</view>

		<!-- 报告列表 -->
		<view class="mr-card">
			<view class="mr-section-title">我的报告（{{ list.length }}）</view>
			<view v-if="loading && !list.length" class="mr-skeleton" style="height:120rpx;margin-bottom:16rpx" />
			<mr-empty
				v-else-if="!list.length"
				icon="report"
				title="还没有报告"
				desc="选择模板与来源，生成你的第一份科研报告。"
			/>
			<view v-for="r in list" :key="r._id" class="report-card">
				<view class="rp-head" @click="viewReport(r)">
					<view class="rp-icon"><mr-icon name="report" :size="20" color="#fff" /></view>
					<view class="rp-main">
						<text class="rp-title mr-ellipsis">{{ r.title }}</text>
						<text class="rp-meta">{{ typeLabel(r.type) }} · {{ formatTime(r.created_at) }}</text>
					</view>
					<text class="mr-tag" :class="r.status === 'completed' ? '' : 'mr-tag--warn'">{{ statusLabel(r.status) }}</text>
				</view>
				<view class="rp-actions">
					<view class="rp-action" @click="viewReport(r)"><mr-icon name="eye" :size="15" color="#1d9c8c" /><text>查看</text></view>
					<view class="rp-action" @click="download(r)"><mr-icon name="download" :size="15" color="#4a90c2" /><text>下载</text></view>
					<view class="rp-action rp-action--danger" @click="remove(r)"><mr-icon name="trash" :size="15" color="#d96557" /><text>删除</text></view>
				</view>
			</view>
		</view>

		<!-- 报告查看弹窗 -->
		<view v-if="current" class="mr-modal-mask" @click="current = null">
			<view class="mr-modal-panel report-panel" @click.stop>
				<view class="rp-modal-head">
					<text class="rp-modal-title mr-ellipsis">{{ current.title }}</text>
					<view class="rp-modal-close" @click="current = null"><mr-icon name="close" :size="20" color="#556763" /></view>
				</view>
				<scroll-view scroll-y class="rp-modal-body">
					<rich-text v-if="current.content_html" class="rp-rich" :nodes="current.content_html" />
					<text v-else class="rp-markdown">{{ current.content_markdown || '报告内容为空。' }}</text>
				</scroll-view>
				<view class="rp-modal-foot">
					<view class="mr-btn mr-btn-outline flex-btn" @click="download(current)"><mr-icon name="download" :size="16" color="#1d9c8c" /><text style="margin-left:6rpx">下载 Markdown</text></view>
					<view class="mr-btn mr-btn-primary flex-btn" @click="current = null">关闭</view>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, reactive, computed, onBeforeUnmount } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { reportApi } from '@/api/report'
import { aiApi } from '@/api/ai'
import { taskApi } from '@/api/task'
import { literatureApi } from '@/api/literature'
import { datasetApi } from '@/api/dataset'
import { formatTime } from '@/utils/format'

const templates = ref([])
const literatures = ref([])
const datasets = ref([])
const list = ref([])
const loading = ref(false)
const generating = ref(false)
const current = ref(null)
let pollTimer = null

const form = reactive({ type: 'literature_review', literatureId: '', datasetId: '', title: '' })

const selectedLitTitle = computed(() => literatures.value.find((l) => l._id === form.literatureId)?.title || '')
const selectedDsName = computed(() => datasets.value.find((d) => d._id === form.datasetId)?.name || '')

const TYPE_LABEL = {
	literature_review: '文献精读报告',
	data_analysis: '数据分析报告',
	joint_analysis: '联合分析报告',
	research_proposal: '课题设计参考',
	literature: '文献报告',
	data: '数据分析',
	joint: '联合分析'
}
function typeLabel(t) {
	return TYPE_LABEL[t] || t || '科研报告'
}
function statusLabel(s) {
	return { completed: '已完成', processing: '生成中', pending: '排队中', failed: '失败' }[s] || s
}

function onLitPick(e) {
	form.literatureId = literatures.value[e.detail.value]?._id || ''
}
function onDsPick(e) {
	form.datasetId = datasets.value[e.detail.value]?._id || ''
}

async function loadTemplates() {
	try {
		templates.value = await reportApi.listTemplates()
	} catch (e) {
		templates.value = []
	}
}
async function loadSources() {
	try {
		const [lr, dr] = await Promise.all([
			literatureApi.list({ page: 1, pageSize: 100 }).catch(() => ({ list: [] })),
			datasetApi.list({ page: 1, pageSize: 100 }).catch(() => ({ list: [] }))
		])
		literatures.value = lr?.list || lr?.data || (Array.isArray(lr) ? lr : [])
		datasets.value = dr?.list || dr?.data || (Array.isArray(dr) ? dr : [])
	} catch (e) {}
}
async function loadList() {
	loading.value = true
	try {
		const res = await reportApi.list({ page: 1, pageSize: 50 })
		list.value = res?.list || res?.data || (Array.isArray(res) ? res : [])
	} catch (e) {
		list.value = []
	} finally {
		loading.value = false
	}
}

async function generate() {
	if (generating.value) return
	if (!form.literatureId && !form.datasetId) {
		uni.showToast({ title: '请至少选择论文或数据集作为来源', icon: 'none' })
		return
	}
	generating.value = true
	try {
		const res = await aiApi.generateReport({
			type: form.type,
			literatureId: form.literatureId || undefined,
			datasetId: form.datasetId || undefined,
			title: form.title.trim() || undefined
		})
		const taskId = res.taskId
		uni.showToast({ title: '已提交，AI 正在撰写', icon: 'none' })
		pollTask(taskId)
	} catch (e) {
		generating.value = false
		uni.showModal({ title: '提交失败', content: e.message || '请确认已配置 DeepSeek Key 且云服务可用。', showCancel: false })
	}
}

function pollTask(taskId) {
	stopPoll()
	let ticks = 0
	pollTimer = setInterval(async () => {
		ticks += 1
		try {
			const task = await taskApi.get(taskId)
			if (task?.status === 'completed') {
				stopPoll()
				generating.value = false
				uni.showToast({ title: '报告生成完成', icon: 'success' })
				form.title = ''
				loadList()
			} else if (task?.status === 'failed') {
				stopPoll()
				generating.value = false
				uni.showModal({ title: '报告生成失败', content: task.error_message || '请稍后重试或检查 AI 配置。', showCancel: false })
			} else if (ticks > 100) {
				stopPoll()
				generating.value = false
				uni.showToast({ title: '生成时间较长，可稍后在列表查看', icon: 'none' })
				loadList()
			}
		} catch (e) {}
	}, 3000)
}
function stopPoll() {
	if (pollTimer) {
		clearInterval(pollTimer)
		pollTimer = null
	}
}

async function viewReport(r) {
	try {
		const full = await reportApi.get(r._id)
		current.value = full
	} catch (e) {
		uni.showToast({ title: '加载报告失败', icon: 'none' })
	}
}

async function download(r) {
	try {
		const res = await reportApi.getDownloadUrl(r._id, 'md')
		const url = res.url
		// #ifdef H5
		window.open(url, '_blank')
		// #endif
		// #ifndef H5
		uni.showLoading({ title: '下载中…' })
		uni.downloadFile({
			url,
			success: (d) => {
				if (d.statusCode === 200) {
					uni.openDocument({ filePath: d.tempFilePath, showMenu: true, fail: () => uni.showToast({ title: '已下载，可在文件管理查看', icon: 'none' }) })
				}
			},
			fail: () => uni.showToast({ title: '下载失败', icon: 'none' }),
			complete: () => uni.hideLoading()
		})
		// #endif
	} catch (e) {
		uni.showToast({ title: e.message || '获取下载地址失败（报告文件可能尚未生成）', icon: 'none' })
	}
}

async function remove(r) {
	const ok = await new Promise((resolve) => uni.showModal({ title: '删除报告', content: `确定删除「${r.title}」吗？云存储文件将一并删除。`, success: (x) => resolve(x.confirm) }))
	if (!ok) return
	try {
		await reportApi.remove(r._id)
		list.value = list.value.filter((x) => x._id !== r._id)
	} catch (e) {}
}

onShow(() => {
	loadTemplates()
	loadSources()
	loadList()
})
onBeforeUnmount(stopPoll)
</script>

<style lang="scss" scoped>
.field-label { display: block; font-size: 24rpx; font-weight: 600; color: #3a4d49; margin: 22rpx 0 14rpx; }
.tpl-list { display: flex; flex-direction: column; gap: 14rpx; }
.tpl-card { display: flex; align-items: flex-start; padding: 20rpx 22rpx; border: 1rpx solid #e0eae7; border-radius: 16rpx; background: #fff; }
.tpl-card.is-on { border-color: #2fb8a6; background: #f4fbf9; box-shadow: 0 0 0 2rpx rgba(47,184,166,.12); }
.tpl-radio { width: 34rpx; height: 34rpx; border-radius: 50%; border: 2rpx solid #c4d2ce; margin-top: 4rpx; margin-right: 16rpx; flex-shrink: 0; position: relative; }
.tpl-radio.is-on { border-color: #2fb8a6; }
.tpl-radio.is-on::after { content: ''; position: absolute; width: 16rpx; height: 16rpx; border-radius: 50%; background: #2fb8a6; top: 7rpx; left: 7rpx; }
.tpl-body { flex: 1; min-width: 0; }
.tpl-name { display: block; font-size: 27rpx; font-weight: 600; color: #1e2d2a; }
.tpl-desc { display: block; font-size: 22rpx; color: #8fa09c; line-height: 1.6; margin-top: 6rpx; }
.tpl-sections { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 12rpx; }
.tpl-section { font-size: 19rpx; color: #147a6e; background: #e3f5f1; border-radius: 6rpx; padding: 3rpx 12rpx; }
.pick-block { margin-bottom: 16rpx; }
.pick-label { display: block; font-size: 23rpx; color: #556763; margin-bottom: 10rpx; }
.picker-box { display: flex; align-items: center; justify-content: space-between; min-height: 80rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; }
.picker-box.is-placeholder { color: #a7b5b1; }
.picker-text { flex: 1; min-width: 0; font-size: 25rpx; color: #1e2d2a; margin-right: 14rpx; }
.title-input { width: 100%; height: 84rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; font-size: 25rpx; color: #1e2d2a; box-sizing: border-box; }
.ph { color: #a7b5b1; }
.gen-btn { width: 100%; height: 92rpx; margin-top: 28rpx; font-size: 29rpx; }
.gen-btn.is-disabled { opacity: .6; }
.gen-note { display: block; font-size: 20rpx; color: #a7b5b1; line-height: 1.6; margin-top: 14rpx; }
.report-card { background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 16rpx; padding: 22rpx 24rpx; margin-bottom: 14rpx; }
.rp-head { display: flex; align-items: center; }
.rp-icon { width: 72rpx; height: 72rpx; border-radius: 16rpx; background: #2fb8a6; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.rp-main { flex: 1; min-width: 0; margin: 0 16rpx; }
.rp-title { display: block; font-size: 27rpx; font-weight: 600; color: #1e2d2a; }
.rp-meta { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 6rpx; }
.rp-actions { display: flex; gap: 32rpx; margin-top: 16rpx; padding-top: 14rpx; border-top: 1rpx solid #eef3f2; }
.rp-action { display: inline-flex; align-items: center; font-size: 23rpx; color: #1d9c8c; }
.rp-action text { margin-left: 8rpx; }
.rp-action--danger { color: #d96557; margin-left: auto; }
.report-panel { width: 92%; max-width: 720rpx; height: 82vh; display: flex; flex-direction: column; padding: 0; overflow: hidden; }
.rp-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 28rpx 30rpx; border-bottom: 1rpx solid #eef3f2; flex-shrink: 0; }
.rp-modal-title { flex: 1; min-width: 0; font-size: 30rpx; font-weight: 700; color: #1e2d2a; margin-right: 16rpx; }
.rp-modal-close { width: 56rpx; height: 56rpx; display: flex; align-items: center; justify-content: center; }
.rp-modal-body { flex: 1; min-height: 0; padding: 28rpx 30rpx; }
.rp-rich { font-size: 26rpx; color: #2c3e3a; line-height: 1.9; }
.rp-markdown { font-size: 25rpx; color: #2c3e3a; line-height: 1.9; white-space: pre-wrap; }
.rp-modal-foot { display: flex; gap: 16rpx; padding: 20rpx 30rpx calc(20rpx + env(safe-area-inset-bottom)); border-top: 1rpx solid #eef3f2; flex-shrink: 0; }
.flex-btn { flex: 1; }
</style>
