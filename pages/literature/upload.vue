<template>
	<mr-layout title="上传论文" subtitle="PDF 上传后由云端 AI 自动结构化解析">
		<!-- 隐私提示 -->
		<view class="mr-card privacy-card">
			<view class="privacy-head">
				<mr-icon name="shieldCheck" :size="20" color="#1d9c8c" />
				<text class="privacy-title">数据与隐私说明</text>
			</view>
			<text class="privacy-text">{{ PRIVACY_NOTICE }}</text>
			<text class="privacy-text">论文仅存储在你的专属云空间，解析结果仅你本人可见；AI 提取在服务端完成，不会用于模型训练。</text>
		</view>

		<!-- 选择文件 -->
		<view class="mr-card">
			<view class="mr-section-title">1. 选择论文 PDF</view>
			<view v-if="!file" class="upload-zone" @click="choosePdf">
				<view class="upload-icon">
					<mr-icon name="upload" :size="34" color="#1d9c8c" />
				</view>
				<text class="upload-title">点击选择 PDF 文件</text>
				<text class="upload-desc">支持中英文医学论文，单文件不超过 50MB；扫描件（无文字层）暂不支持 OCR</text>
				<view class="upload-btn">选择文件</view>
			</view>

			<view v-else class="file-card">
				<view class="file-icon">
					<mr-icon name="doc" :size="26" color="#fff" />
				</view>
				<view class="file-meta">
					<text class="file-name mr-ellipsis">{{ file.name }}</text>
					<text class="file-size">{{ formatFileSize(file.size) }}</text>
				</view>
				<view v-if="!running" class="file-remove" @click="resetFile">
					<mr-icon name="close" :size="18" color="#d96557" />
				</view>
			</view>

			<view v-if="uploadProgress > 0 && uploadProgress < 100" class="progress-block">
				<view class="progress-label"><text>正在上传到云存储…</text><text>{{ uploadProgress }}%</text></view>
				<view class="progress-bar"><view class="progress-inner" :style="{ width: uploadProgress + '%' }" /></view>
			</view>
		</view>

		<!-- 可选信息 -->
		<view class="mr-card">
			<view class="mr-section-title">2. 分类与标签（可选）</view>
			<text class="field-label">所属分类</text>
			<view class="category-grid">
				<view
					v-for="c in categories"
					:key="c"
					class="cat-chip"
					:class="{ 'is-active': category === c }"
					@click="category = c"
				>{{ c }}</view>
			</view>
			<text class="field-label" style="margin-top:24rpx">标签（用逗号分隔，如：脓毒症,预后模型）</text>
			<input v-model="tagInput" class="mr-input" placeholder="多个标签用英文逗号分隔" />
		</view>

		<!-- 解析进度 -->
		<view v-if="task" class="mr-card">
			<view class="mr-section-title">3. AI 解析进度</view>
			<mr-task-progress :task="task" @retry="retryTask" @cancel="cancelTask" />
			<view v-if="task.status === 'completed' && task.ai_degraded" class="degraded-tip">
				正文与关键词已解析完成；AI 深度结构化（研究方法、数据提取等）需在「我的 → API 配置」填入 DeepSeek Key 后，对该论文重新解析即可启用。
			</view>
			<view v-if="task.status === 'completed'" class="done-actions">
				<view class="mr-btn mr-btn-primary" @click="goDetail">查看解析结果</view>
				<view class="mr-btn mr-btn-outline" @click="resetAll">继续上传下一篇</view>
			</view>
			<view v-else-if="task.status === 'failed'" class="done-actions">
				<view class="mr-btn mr-btn-primary" @click="retryTask">重新解析</view>
				<view class="mr-btn mr-btn-outline" @click="goList">返回文献库</view>
			</view>
		</view>

		<!-- 提交 -->
		<view v-if="file && !task" class="submit-bar">
			<view class="mr-btn mr-btn-primary submit-btn" :class="{ 'is-disabled': running }" @click="startUpload">
				{{ running ? '提交中…' : '上传并开始智能解析' }}
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { parserApi } from '@/api/parser'
import { literatureApi } from '@/api/literature'
import { LITERATURE_CATEGORIES, PRIVACY_NOTICE } from '@/utils/constants'
import { formatFileSize } from '@/utils/format'

const categories = LITERATURE_CATEGORIES
const file = ref(null)
const rawFile = ref(null) // H5 端原生 File 对象，用于 base64 上传
const category = ref('')
const tagInput = ref('')
const uploadProgress = ref(0)
const running = ref(false)
const task = ref(null)
let pollTimer = null
let literatureId = ''

function choosePdf() {
	// #ifdef H5
	uni.chooseFile({
		count: 1,
		type: 'file',
		extension: ['.pdf'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		},
		fail: () => {}
	})
	// #endif
	// #ifdef MP-WEIXIN
	uni.chooseMessageFile({
		count: 1,
		type: 'file',
		extension: ['pdf'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		}
	})
	// #endif
	// #ifdef APP-PLUS
	uni.chooseFile({
		count: 1,
		extension: ['.pdf'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		}
	})
	// #endif
}

function setFile(f) {
	const name = f.name || f.path?.split('/').pop() || '论文.pdf'
	if (!/\.pdf$/i.test(name)) {
		uni.showToast({ title: '目前仅支持 PDF 格式', icon: 'none' })
		return
	}
	if (f.size && f.size > 50 * 1024 * 1024) {
		uni.showToast({ title: '文件不能超过 50MB', icon: 'none' })
		return
	}
	file.value = { path: f.path || f.tempFilePath, name, size: f.size || 0 }
	// H5 端 uni.chooseFile 的 tempFile 通常带原生 File；保留以便 base64 上传
	rawFile.value = f.file || f
}

function resetFile() {
	file.value = null
	rawFile.value = null
	uploadProgress.value = 0
}

async function startUpload() {
	if (!file.value || running.value) return
	running.value = true
	uploadProgress.value = 0
	try {
		const res = await parserApi.uploadAndParse(file.value.path, file.value.name, (p) => {
			uploadProgress.value = p
		}, rawFile.value)
		literatureId = res.literatureId
		// 保存用户选择的分类/标签
		if (category.value || tagInput.value.trim()) {
			const tags = tagInput.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
			try {
				await literatureApi.updateCategory(literatureId, category.value || '其他')
				if (tags.length) await literatureApi.updateTags(literatureId, tags)
			} catch (e) {}
		}
		task.value = { task_id: res.taskId, status: 'pending', progress: 0, current_step: '排队中' }
		startPolling(res.taskId)
	} catch (e) {
		uni.showToast({ title: e.message || '上传失败，请重试', icon: 'none' })
	} finally {
		running.value = false
	}
}

function startPolling(taskId) {
	stopPolling()
	pollTimer = setInterval(async () => {
		try {
			const t = await parserApi.getTask(taskId)
			task.value = t
			if (['completed', 'failed', 'cancelled'].includes(t.status)) {
				stopPolling()
				if (t.status === 'completed') {
					uni.showToast({ title: t.ai_degraded ? '文本解析完成' : '解析完成', icon: 'success' })
				}
			}
		} catch (e) {}
	}, 3000)
}
function stopPolling() {
	if (pollTimer) {
		clearInterval(pollTimer)
		pollTimer = null
	}
}

async function retryTask() {
	if (!task.value) return
	try {
		await parserApi.resume(task.value.task_id)
		task.value = { ...task.value, status: 'pending', progress: 0, current_step: '重新排队' }
		startPolling(task.value.task_id)
	} catch (e) {}
}
async function cancelTask() {
	if (!task.value) return
	try {
		await parserApi.cancel(task.value.task_id)
		task.value = { ...task.value, status: 'cancelled' }
		stopPolling()
	} catch (e) {}
}

function goDetail() {
	uni.redirectTo({ url: `/pages/literature/detail?id=${literatureId}` })
}
function goList() {
	uni.redirectTo({ url: '/pages/literature/list' })
}
function resetAll() {
	stopPolling()
	file.value = null
	rawFile.value = null
	task.value = null
	uploadProgress.value = 0
	tagInput.value = ''
	category.value = ''
}

onBeforeUnmount(stopPolling)
</script>

<style lang="scss" scoped>
.privacy-card {
	background: linear-gradient(135deg, #f0faf7, #e9f5f1);
	border-color: #cfe9e2;
}
.privacy-head {
	display: flex;
	align-items: center;
	margin-bottom: 12rpx;
}
.privacy-title {
	font-size: 27rpx;
	font-weight: 600;
	color: #147a6e;
	margin-left: 10rpx;
}
.privacy-text {
	display: block;
	font-size: 23rpx;
	color: #4a6b64;
	line-height: 1.7;
	margin-top: 6rpx;
}
.upload-zone {
	border: 2rpx dashed #9fd4c9;
	border-radius: 20rpx;
	padding: 56rpx 32rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	background: #f8fdfc;
}
.upload-icon {
	width: 112rpx;
	height: 112rpx;
	border-radius: 50%;
	background: #e3f5f1;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-bottom: 20rpx;
}
.upload-title {
	font-size: 29rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.upload-desc {
	font-size: 22rpx;
	color: #8fa09c;
	text-align: center;
	margin-top: 12rpx;
	line-height: 1.6;
}
.upload-btn {
	margin-top: 28rpx;
	height: 72rpx;
	padding: 0 44rpx;
	border-radius: 14rpx;
	background: #2fb8a6;
	color: #fff;
	font-size: 27rpx;
	display: flex;
	align-items: center;
}
.file-card {
	display: flex;
	align-items: center;
	padding: 24rpx;
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 18rpx;
}
.file-icon {
	width: 80rpx;
	height: 80rpx;
	border-radius: 18rpx;
	background: #6fa8c9;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.file-meta {
	flex: 1;
	min-width: 0;
	margin-left: 20rpx;
}
.file-name {
	font-size: 27rpx;
	font-weight: 600;
	color: #1e2d2a;
}
.file-size {
	display: block;
	font-size: 22rpx;
	color: #8fa09c;
	margin-top: 6rpx;
}
.file-remove {
	width: 56rpx;
	height: 56rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.progress-block {
	margin-top: 24rpx;
}
.progress-label {
	display: flex;
	justify-content: space-between;
	font-size: 23rpx;
	color: #556763;
	margin-bottom: 12rpx;
}
.progress-bar {
	height: 14rpx;
	border-radius: 7rpx;
	background: #e6efec;
	overflow: hidden;
}
.progress-inner {
	height: 100%;
	background: #2fb8a6;
	border-radius: 7rpx;
	transition: width 0.3s;
}
.field-label {
	display: block;
	font-size: 24rpx;
	color: #556763;
	margin-bottom: 14rpx;
}
.category-grid {
	display: flex;
	flex-wrap: wrap;
	gap: 14rpx;
}
.cat-chip {
	padding: 12rpx 26rpx;
	border-radius: 999rpx;
	background: #f1f6f4;
	font-size: 24rpx;
	color: #556763;
}
.cat-chip.is-active {
	background: #e3f5f1;
	color: #1d9c8c;
	font-weight: 600;
}
.mr-input {
	width: 100%;
	height: 80rpx;
	background: #f8fbfa;
	border: 1rpx solid #e4eeeb;
	border-radius: 14rpx;
	padding: 0 24rpx;
	font-size: 26rpx;
}
.done-actions {
	display: flex;
	gap: 20rpx;
	margin-top: 24rpx;
}
.done-actions .mr-btn {
	flex: 1;
}
.degraded-tip {
	margin-top: 20rpx;
	padding: 16rpx 20rpx;
	background: #fdf6e7;
	border: 1rpx solid #ecd9a8;
	border-radius: 14rpx;
	color: #8a5a12;
	font-size: 22rpx;
	line-height: 1.6;
}
.submit-bar {
	position: fixed;
	left: 0;
	right: 0;
	bottom: calc(120rpx + env(safe-area-inset-bottom));
	padding: 20rpx 32rpx;
	background: rgba(245, 250, 248, 0.95);
	border-top: 1rpx solid #e4eeeb;
	z-index: 50;
}
.submit-btn {
	width: 100%;
}
.is-disabled {
	opacity: 0.6;
}
</style>
