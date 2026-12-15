<template>
	<mr-layout title="上传科研数据" subtitle="CSV / Excel 自动识别字段、检查质量并建立分析项目">
		<view class="mr-card privacy-card">
			<view class="privacy-head">
				<mr-icon name="shieldCheck" :size="20" color="#1d9c8c" />
				<text class="privacy-title">数据安全</text>
			</view>
			<text class="privacy-text">数据优先在本机 Python 统计服务中计算，默认不出本机；同时加密存储到你的专属云空间用于跨设备查看与云端兜底计算。上传前请移除姓名、住院号、手机号、身份证号等直接标识符。</text>
		</view>

		<!-- 选择文件 -->
		<view class="mr-card">
			<view class="mr-section-title">1. 选择数据文件</view>
			<view v-if="!file" class="upload-zone" @click="chooseFile">
				<view class="upload-icon"><mr-icon name="database" :size="34" color="#1d9c8c" /></view>
				<text class="upload-title">点击选择 CSV / Excel 文件</text>
				<text class="upload-desc">支持 .csv .xlsx .xls；第一行应为列名，建议首列为样本编号，不超过 50MB</text>
				<view class="upload-btn">选择文件</view>
			</view>
			<view v-else class="file-card">
				<view class="file-icon"><mr-icon name="table" :size="26" color="#fff" /></view>
				<view class="file-meta">
					<text class="file-name mr-ellipsis">{{ file.name }}</text>
					<text class="file-size">{{ formatFileSize(file.size) }}</text>
				</view>
				<view v-if="stage === 'idle'" class="file-remove" @click="resetFile"><mr-icon name="close" :size="18" color="#d96557" /></view>
			</view>

			<view v-if="stage !== 'idle'" class="stage-block">
				<view class="stage-row" :class="{ 'is-done': pythonDone, 'is-active': stage === 'python' }">
					<mr-icon :name="pythonDone ? 'checkCircle' : 'server'" :size="17" :color="pythonDone ? '#3fa97a' : '#1d9c8c'" />
					<text class="stage-label">本地 Python 统计服务解析</text>
					<text class="stage-state">{{ pythonStateText }}</text>
				</view>
				<view class="stage-row" :class="{ 'is-done': cloudDone, 'is-active': stage === 'cloud' }">
					<mr-icon :name="cloudDone ? 'checkCircle' : 'database'" :size="17" :color="cloudDone ? '#3fa97a' : '#1d9c8c'" />
					<text class="stage-label">云端数据项目持久化</text>
					<text class="stage-state">{{ cloudStateText }}</text>
				</view>
				<view v-if="uploadProgress > 0" class="progress-bar"><view class="progress-inner" :style="{ width: uploadProgress + '%' }" /></view>
			</view>
		</view>

		<!-- 本地解析预览 -->
		<view v-if="pythonPreview" class="mr-card">
			<view class="mr-section-title">2. 本地解析预览（真实计算）</view>
			<view class="preview-summary">
				<view class="pv-item"><text class="pv-num">{{ pythonPreview.rowCount }}</text><text class="pv-label">行</text></view>
				<view class="pv-item"><text class="pv-num">{{ pythonPreview.columnCount }}</text><text class="pv-label">列</text></view>
				<view class="pv-item"><text class="pv-num" :class="scoreClass(pythonPreview.quality?.score)">{{ pythonPreview.quality?.score ?? '—' }}</text><text class="pv-label">质量分</text></view>
			</view>
			<scroll-view scroll-x class="preview-table">
				<view class="pv-table">
					<view class="pv-tr pv-thead">
						<text v-for="c in pythonPreview.columns" :key="c.name" class="pv-th">{{ c.name }}</text>
					</view>
					<view v-for="(row, i) in pythonPreview.preview.slice(0, 8)" :key="i" class="pv-tr">
						<text v-for="c in pythonPreview.columns" :key="c.name" class="pv-td">{{ formatCell(row[c.name]) }}</text>
					</view>
				</view>
			</scroll-view>
			<text class="preview-note">仅预览前 8 行，完整数据已在本机服务缓存，可用于描述统计、推断检验与图表。</text>
		</view>

		<!-- 提交 -->
		<view v-if="file && stage === 'idle'" class="submit-bar">
			<view class="mr-btn mr-btn-primary submit-btn" @click="startImport">开始导入并解析</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref } from 'vue'
import { pythonApi } from '@/api/python'
import { datasetApi } from '@/api/dataset'
import { storage } from '@/utils/storage'
import { formatFileSize } from '@/utils/format'

const file = ref(null)
const rawFile = ref(null) // H5 端原生 File 对象，用于 base64 上传
const stage = ref('idle') // idle | python | cloud | done | error
const uploadProgress = ref(0)
const pythonPreview = ref(null)
const pyDatasetId = ref('')
const cloudDatasetId = ref('')
const pythonDone = ref(false)
const cloudDone = ref(false)
const pythonStateText = ref('等待')
const cloudStateText = ref('等待')

function chooseFile() {
	// #ifdef H5
	uni.chooseFile({
		count: 1,
		type: 'file',
		extension: ['.csv', '.xlsx', '.xls'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		}
	})
	// #endif
	// #ifdef MP-WEIXIN
	uni.chooseMessageFile({
		count: 1,
		type: 'file',
		extension: ['csv', 'xlsx', 'xls'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		}
	})
	// #endif
	// #ifdef APP-PLUS
	uni.chooseFile({
		count: 1,
		extension: ['.csv', '.xlsx', '.xls'],
		success: (res) => {
			const f = res.tempFiles && res.tempFiles[0]
			if (f) setFile(f)
		}
	})
	// #endif
}

function setFile(f) {
	const name = f.name || f.path?.split('/').pop() || 'data.csv'
	if (!/\.(csv|xlsx|xls)$/i.test(name)) {
		uni.showToast({ title: '仅支持 CSV / XLSX / XLS', icon: 'none' })
		return
	}
	if (f.size && f.size > 50 * 1024 * 1024) {
		uni.showToast({ title: '文件不能超过 50MB', icon: 'none' })
		return
	}
	file.value = { path: f.path || f.tempFilePath, name, size: f.size || 0 }
	// H5 端保留原生 File，供 base64 云对象上传（绕开云存储 CORS）
	rawFile.value = f.file || f
}
function resetFile() {
	file.value = null
	rawFile.value = null
	stage.value = 'idle'
	pythonPreview.value = null
	pythonDone.value = false
	cloudDone.value = false
}

function formatCell(v) {
	if (v === null || v === undefined || v === '') return '—'
	if (typeof v === 'object') return JSON.stringify(v)
	return String(v)
}
function scoreClass(s) {
	if (s == null) return ''
	if (s >= 85) return 'score-good'
	if (s >= 60) return 'score-mid'
	return 'score-bad'
}

async function startImport() {
	if (!file.value) return
	stage.value = 'python'
	uploadProgress.value = 0

	// 阶段一：本地 Python 解析（失败不阻断云端导入）
	try {
		const health = await pythonApi.health()
		if (health?.status === 'ok') {
			pythonStateText.value = '解析中…'
			const pyRes = await pythonApi.uploadDataset(file.value.path, file.value.name)
			pyDatasetId.value = pyRes.datasetId
			pythonPreview.value = pyRes
			pythonDone.value = true
			pythonStateText.value = '完成'
		} else {
			pythonStateText.value = '服务异常，已跳过'
		}
	} catch (e) {
		pythonDone.value = false
		pythonStateText.value = '未启动，已跳过'
	}

	// 阶段二：云端持久化
	stage.value = 'cloud'
	cloudStateText.value = '上传中…'
	try {
		const cloudRes = await datasetApi.uploadAndImport(file.value.path, file.value.name, (p) => {
			uploadProgress.value = p
		}, rawFile.value)
		cloudDatasetId.value = cloudRes.datasetId || cloudRes._id || cloudRes.id
		cloudDone.value = true
		cloudStateText.value = '完成'
		stage.value = 'done'

		// 关联本地 Python 数据集 ID，供后续统计页使用
		if (cloudDatasetId.value && pyDatasetId.value) {
			const map = storage.get('dataset_py_map', {}) || {}
			map[cloudDatasetId.value] = pyDatasetId.value
			storage.set('dataset_py_map', map)
			storage.set('last_py_dataset', pyDatasetId.value)
		}

		uni.showToast({ title: '导入完成', icon: 'success' })
		setTimeout(() => {
			uni.redirectTo({ url: `/pages/analysis/quality?id=${cloudDatasetId.value}&pyId=${pyDatasetId.value || ''}` })
		}, 700)
	} catch (e) {
		stage.value = 'error'
		cloudStateText.value = '失败'
		uni.showModal({
			title: '云端导入失败',
			content: e.message || '请确认已在 HBuilderX 关联 uniCloud 服务空间并部署 dataset-co。本地解析结果仍可在 Python 服务中使用。',
			showCancel: false
		})
	}
}
</script>

<style lang="scss" scoped>
.privacy-card { background: linear-gradient(135deg, #f0faf7, #e9f5f1); border-color: #cfe9e2; }
.privacy-head { display: flex; align-items: center; margin-bottom: 12rpx; }
.privacy-title { font-size: 27rpx; font-weight: 600; color: #147a6e; margin-left: 10rpx; }
.privacy-text { display: block; font-size: 23rpx; color: #4a6b64; line-height: 1.7; }
.upload-zone { border: 2rpx dashed #9fd4c9; border-radius: 20rpx; padding: 56rpx 32rpx; display: flex; flex-direction: column; align-items: center; background: #f8fdfc; }
.upload-icon { width: 112rpx; height: 112rpx; border-radius: 50%; background: #e3f5f1; display: flex; align-items: center; justify-content: center; margin-bottom: 20rpx; }
.upload-title { font-size: 29rpx; font-weight: 600; color: #1e2d2a; }
.upload-desc { font-size: 22rpx; color: #8fa09c; text-align: center; margin-top: 12rpx; line-height: 1.6; }
.upload-btn { margin-top: 28rpx; height: 72rpx; padding: 0 44rpx; border-radius: 14rpx; background: #2fb8a6; color: #fff; font-size: 27rpx; display: flex; align-items: center; }
.file-card { display: flex; align-items: center; padding: 24rpx; background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 18rpx; }
.file-icon { width: 80rpx; height: 80rpx; border-radius: 18rpx; background: #3fa97a; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.file-meta { flex: 1; min-width: 0; margin-left: 20rpx; }
.file-name { font-size: 27rpx; font-weight: 600; color: #1e2d2a; }
.file-size { display: block; font-size: 22rpx; color: #8fa09c; margin-top: 6rpx; }
.file-remove { width: 56rpx; height: 56rpx; display: flex; align-items: center; justify-content: center; }
.stage-block { margin-top: 24rpx; }
.stage-row { display: flex; align-items: center; padding: 14rpx 0; }
.stage-label { flex: 1; font-size: 25rpx; color: #556763; margin-left: 12rpx; }
.stage-state { font-size: 22rpx; color: #8fa09c; }
.stage-row.is-done .stage-label { color: #3fa97a; }
.stage-row.is-active .stage-label { color: #1d9c8c; font-weight: 600; }
.progress-bar { height: 12rpx; border-radius: 6rpx; background: #e6efec; overflow: hidden; margin-top: 12rpx; }
.progress-inner { height: 100%; background: #2fb8a6; transition: width .3s; }
.preview-summary { display: flex; gap: 18rpx; margin-bottom: 20rpx; }
.pv-item { flex: 1; background: #f8fbfa; border-radius: 16rpx; padding: 22rpx; display: flex; flex-direction: column; align-items: center; }
.pv-num { font-size: 40rpx; font-weight: 700; color: #1d9c8c; }
.pv-label { font-size: 21rpx; color: #8fa09c; margin-top: 4rpx; }
.score-good { color: #3fa97a; }
.score-mid { color: #d9932b; }
.score-bad { color: #d96557; }
.preview-table { width: 100%; border: 1rpx solid #e4eeeb; border-radius: 12rpx; }
.pv-table { min-width: 100%; }
.pv-tr { display: flex; }
.pv-thead { background: #f1f6f4; }
.pv-th, .pv-td { flex-shrink: 0; min-width: 160rpx; max-width: 240rpx; padding: 14rpx 18rpx; font-size: 22rpx; border-right: 1rpx solid #eef3f2; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.pv-th { color: #147a6e; font-weight: 600; }
.pv-td { color: #556763; }
.preview-note { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 14rpx; }
.submit-bar { position: fixed; left: 0; right: 0; bottom: calc(120rpx + env(safe-area-inset-bottom)); padding: 20rpx 32rpx; background: rgba(245,250,248,.95); border-top: 1rpx solid #e4eeeb; z-index: 50; }
.submit-btn { width: 100%; }
</style>
