<template>
	<mr-layout title="推断统计" subtitle="真实统计检验 · 双引擎 · 结果可追溯与 AI 解读">
		<!-- 数据集信息 -->
		<view v-if="dataset" class="mr-card ds-bar">
			<mr-icon name="table" :size="18" color="#1d9c8c" />
			<text class="ds-bar-name mr-ellipsis">{{ dataset.name }}</text>
			<text class="ds-bar-meta">{{ dataset.row_count || 0 }} 行 × {{ dataset.column_count || 0 }} 列</text>
		</view>

		<!-- 方法选择 -->
		<view class="mr-card">
			<view class="mr-section-title">1. 选择统计方法</view>
			<view class="phase-tabs">
				<view class="phase-tab" :class="{ 'is-on': activePhase === 1 }" @click="activePhase = 1">基础检验（9）</view>
				<view class="phase-tab" :class="{ 'is-on': activePhase === 2 }" @click="activePhase = 2">高级模型（5）</view>
			</view>
			<view class="method-grid">
				<view
					v-for="m in phaseMethods"
					:key="m.value"
					class="method-chip"
					:class="{ 'is-on': method === m.value, 'is-locked': m.phase === 2 && !pyId }"
					@click="selectMethod(m)"
				>
					<text class="method-label">{{ m.label }}</text>
					<text class="method-data">{{ m.data }}</text>
					<text v-if="m.phase === 2" class="method-badge">需 Python</text>
				</view>
			</view>
		</view>

		<!-- 变量配置 -->
		<view class="mr-card">
			<view class="mr-section-title">2. 配置变量</view>
			<view v-if="!currentSlots.length" class="empty-inline">请先选择统计方法</view>
			<view v-for="slot in currentSlots" :key="slot.key" class="slot-block">
				<view class="slot-label">
					<text>{{ slot.label }}</text>
					<text v-if="slot.required" class="slot-req">*</text>
					<text v-if="slot.optional" class="slot-opt">可选</text>
				</view>

				<!-- 单列选择 -->
				<picker
					v-if="slot.kind === 'column'"
					mode="selector"
					:range="columnOptions(slot)"
					range-key="name"
					@change="onColumnPick(slot, $event)"
				>
					<view class="picker-box" :class="{ 'is-placeholder': !vars[slot.key] }">
						<text>{{ vars[slot.key] || '请选择变量列' }}</text>
						<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
					</view>
				</picker>

				<!-- 多列选择 -->
				<view v-else-if="slot.kind === 'multi'" class="multi-chips">
					<view
						v-for="c in columnOptions(slot)"
						:key="c.name"
						class="pick-chip"
						:class="{ 'is-on': (vars[slot.key] || []).includes(c.name) }"
						@click="toggleMulti(slot.key, c.name)"
					>
						<mr-icon v-if="(vars[slot.key] || []).includes(c.name)" name="check" :size="12" color="#fff" />
						<text>{{ c.name }}</text>
					</view>
				</view>

				<!-- 分组取值 -->
				<view v-else-if="slot.kind === 'groupValue'" class="group-value-row">
					<picker
						mode="selector"
						:range="groupValueOptions(slot)"
						@change="onGroupValuePick(slot, $event)"
						class="gv-picker"
					>
						<view class="picker-box" :class="{ 'is-placeholder': !vars[slot.key] }">
							<text>{{ vars[slot.key] || (slot.depends ? `选择「${slot.depends}」中的取值` : '选择取值') }}</text>
							<mr-icon name="chevronDown" :size="16" color="#8fa09c" />
						</view>
					</picker>
					<input
						class="gv-input"
						v-model="vars[slot.key]"
						placeholder="或手动输入"
						placeholder-class="ph"
					/>
				</view>
			</view>
		</view>

		<!-- 引擎选择 -->
		<view class="mr-card">
			<view class="mr-section-title">3. 计算引擎</view>
			<view class="engine-options">
				<view class="engine-opt" :class="{ 'is-on': engine === 'python', 'is-disabled': !pythonUsable }" @click="pythonUsable && (engine = 'python')">
					<view class="engine-radio" :class="{ 'is-on': engine === 'python' }" />
					<view class="engine-body">
						<text class="engine-name">本地 Python 统计服务</text>
						<text class="engine-desc">pandas / scipy / statsmodels / lifelines，支持全部 14 种方法与高级模型</text>
					</view>
					<text class="engine-state" :class="pythonOnline ? 'ok' : 'off'">{{ pythonOnline ? '在线' : '未启动' }}</text>
				</view>
				<view class="engine-opt" :class="{ 'is-on': engine === 'cloud', 'is-disabled': methodMeta.phase === 2 }" @click="methodMeta.phase === 1 && (engine = 'cloud')">
					<view class="engine-radio" :class="{ 'is-on': engine === 'cloud' }" />
					<view class="engine-body">
						<text class="engine-name">云端内置统计引擎（兜底）</text>
						<text class="engine-desc">零依赖 Node 真实数学引擎，支持 9 种基础检验；Python 未启动时可用</text>
					</view>
					<text class="engine-state" :class="methodMeta.phase === 2 ? 'off' : 'ok'">{{ methodMeta.phase === 2 ? '不支持' : '可用' }}</text>
				</view>
			</view>
			<view v-if="!pythonUsable && methodMeta.phase === 2" class="engine-warn">
				<mr-icon name="alert" :size="15" color="#d9932b" />
				<text>高级模型（回归/生存/ROC）必须启动本地 Python 服务，请运行 python-service/start.bat。</text>
			</view>
		</view>

		<!-- 执行 -->
		<view class="run-wrap">
			<view class="mr-btn mr-btn-primary run-btn" :class="{ 'is-disabled': running }" @click="run">
				<mr-icon v-if="running" name="refresh" :size="18" color="#fff" />
				<text>{{ running ? '正在真实计算…' : '开始统计检验' }}</text>
			</view>
		</view>

		<!-- 结果 -->
		<view v-if="result" class="mr-card result-card">
			<view class="result-head">
				<view>
					<text class="result-method">{{ result.methodLabel || methodMeta.label }}</text>
					<text class="result-engine">引擎：{{ result.engine === 'python' ? 'Python（scipy/statsmodels）' : '云端 Node 数学引擎' }}</text>
				</view>
				<text class="mr-tag" :class="pClass(result.pValue)">{{ pText(result.pValue) }}</text>
			</view>

			<!-- 核心指标 -->
			<view class="metric-grid">
				<view class="m-item">
					<text class="m-k">{{ result.statisticName || '统计量' }}</text>
					<text class="m-v">{{ fmt(result.statistic) }}</text>
				</view>
				<view class="m-item">
					<text class="m-k">P 值</text>
					<text class="m-v" :class="pClass(result.pValue)">{{ fmtP(result.pValue) }}</text>
				</view>
				<view v-if="result.df != null" class="m-item">
					<text class="m-k">自由度 df</text>
					<text class="m-v">{{ fmt(result.df) }}</text>
				</view>
				<view v-if="result.n != null" class="m-item">
					<text class="m-k">样本量 n</text>
					<text class="m-v">{{ result.n }}</text>
				</view>
				<view v-if="result.effectSize != null" class="m-item">
					<text class="m-k">效应量</text>
					<text class="m-v">{{ fmt(result.effectSize) }}</text>
				</view>
				<view v-if="ciText(result.ci95)" class="m-item m-item--wide">
					<text class="m-k">95% 置信区间</text>
					<text class="m-v">{{ ciText(result.ci95) }}</text>
				</view>
			</view>

			<!-- 显著性客观提示 -->
			<view class="sig-bar" :class="pClass(result.pValue)">
				<mr-icon :name="result.pValue != null && result.pValue < 0.05 ? 'checkCircle' : 'info'" :size="16"
					:color="result.pValue != null && result.pValue < 0.05 ? '#3fa97a' : '#6fa8c9'" />
				<text>{{ sigHint(result.pValue) }}</text>
			</view>

			<!-- 前提假设 -->
			<view v-if="assumptionList.length" class="result-block">
				<view class="mr-section-title">方法前提检查</view>
				<view v-for="(a, i) in assumptionList" :key="i" class="assump-item">
					<mr-icon :name="a.passed === false ? 'alert' : 'checkCircle'" :size="15"
						:color="a.passed === false ? '#d9932b' : '#3fa97a'" />
					<view class="assump-body">
						<text class="assump-name">{{ a.name || a.key || '前提' }}</text>
						<text v-if="a.message || a.detail" class="assump-msg">{{ a.message || a.detail }}</text>
					</view>
				</view>
			</view>

			<!-- 客观解读 -->
			<view v-if="result.interpretation" class="result-block">
				<view class="mr-section-title">统计结果解读（引擎生成，非 AI 改写数字）</view>
				<text class="interpretation">{{ result.interpretation }}</text>
			</view>

			<!-- 详细结果（标量） -->
			<view v-if="detailEntries.length" class="result-block">
				<view class="mr-section-title">详细输出</view>
				<view v-for="d in detailEntries" :key="d.key" class="detail-row">
					<text class="detail-k">{{ d.label }}</text>
					<text class="detail-v">{{ d.value }}</text>
				</view>
			</view>

			<!-- 结构化明细表（回归系数表 / 列联表等对象数组） -->
			<view v-for="t in detailTables" :key="'tbl-' + t.key" class="result-block">
				<view class="mr-section-title">{{ t.label }}</view>
				<scroll-view scroll-x class="table-scroll" :show-scrollbar="false">
					<view class="data-table">
						<view class="dt-row dt-head">
							<text v-for="c in t.columns" :key="c" class="dt-cell dt-cell--head">{{ detailLabel(c) }}</text>
						</view>
						<view v-for="(row, ri) in t.rows" :key="ri" class="dt-row">
							<text v-for="(cell, ci) in row" :key="ci" class="dt-cell">{{ cellText(cell) }}</text>
						</view>
					</view>
				</scroll-view>
			</view>

			<!-- 嵌套对象（混淆矩阵 / 各组均值与标准差等） -->
			<view v-for="o in detailObjects" :key="'obj-' + o.key" class="result-block">
				<view class="mr-section-title">{{ o.label }}</view>
				<view v-for="(r, i) in o.rows" :key="i" class="detail-row">
					<text class="detail-k">{{ r.label }}</text>
					<text class="detail-v">{{ r.value }}</text>
				</view>
			</view>

			<!-- AI 解读 -->
			<view class="ai-block">
				<view class="ai-head">
					<mr-icon name="sparkles" :size="18" color="#1d9c8c" />
					<text class="ai-title">AI 医学统计解读</text>
				</view>
				<view v-if="!explainText" class="ai-empty">
					<text>基于上述真实统计结果，由 DeepSeek 解释统计含义、临床意义、前提局限与后续建议（AI 不生成或修改任何数字）。</text>
					<view class="mr-btn mr-btn-outline ai-btn" :class="{ 'is-disabled': explaining || !resultId }" @click="doExplain">
						{{ explaining ? 'AI 解读中…' : (resultId ? '生成 AI 解读' : '结果入库后可解读') }}
					</view>
				</view>
				<view v-else class="ai-content">
					<text class="ai-text">{{ explainText }}</text>
				</view>
			</view>
		</view>
	</mr-layout>
</template>

<script setup>
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { datasetApi } from '@/api/dataset'
import { pythonApi } from '@/api/python'
import { analysisApi } from '@/api/analysis'
import { STAT_METHODS } from '@/utils/constants'

const METHOD_SLOTS = {
	independent_t: [
		{ key: 'groupColumn', label: '分组变量（如 对照组/实验组）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'valueColumn', label: '结局数值变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'group1', label: '组 1 取值（如 0 / 对照组）', kind: 'groupValue', depends: 'groupColumn', required: true },
		{ key: 'group2', label: '组 2 取值（如 1 / 实验组）', kind: 'groupValue', depends: 'groupColumn', required: true }
	],
	mannwhitney: [
		{ key: 'groupColumn', label: '分组变量', kind: 'column', accept: 'categorical', required: true },
		{ key: 'valueColumn', label: '数值/有序变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'group1', label: '组 1 取值', kind: 'groupValue', depends: 'groupColumn', required: true },
		{ key: 'group2', label: '组 2 取值', kind: 'groupValue', depends: 'groupColumn', required: true }
	],
	paired_t: [
		{ key: 'xColumn', label: '配对变量 X（如治疗前）', kind: 'column', accept: 'numeric', required: true },
		{ key: 'yColumn', label: '配对变量 Y（如治疗后）', kind: 'column', accept: 'numeric', required: true }
	],
	wilcoxon: [
		{ key: 'xColumn', label: '配对变量 X', kind: 'column', accept: 'numeric', required: true },
		{ key: 'yColumn', label: '配对变量 Y', kind: 'column', accept: 'numeric', required: true }
	],
	anova: [
		{ key: 'groupColumn', label: '分组变量（≥3 组）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'valueColumn', label: '数值变量', kind: 'column', accept: 'numeric', required: true }
	],
	chi_square: [
		{ key: 'rowColumn', label: '行变量（如暴露因素）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'colColumn', label: '列变量（如结局）', kind: 'column', accept: 'categorical', required: true }
	],
	fisher: [
		{ key: 'rowColumn', label: '行变量（2 类）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'colColumn', label: '列变量（2 类）', kind: 'column', accept: 'categorical', required: true }
	],
	pearson: [
		{ key: 'xColumn', label: 'X 变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'yColumn', label: 'Y 变量', kind: 'column', accept: 'numeric', required: true }
	],
	spearman: [
		{ key: 'xColumn', label: 'X 变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'yColumn', label: 'Y 变量', kind: 'column', accept: 'numeric', required: true }
	],
	linear_regression: [
		{ key: 'outcomeColumn', label: '因变量（连续结局）', kind: 'column', accept: 'numeric', required: true },
		{ key: 'predictorColumns', label: '自变量（可多选）', kind: 'multi', accept: 'numeric', required: true }
	],
	logistic_regression: [
		{ key: 'outcomeColumn', label: '结局变量（二分类）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'predictorColumns', label: '预测变量（可多选）', kind: 'multi', accept: 'any', required: true },
		{ key: 'positiveClass', label: '阳性类别（事件=1，可留空默认 1）', kind: 'groupValue', depends: 'outcomeColumn', optional: true }
	],
	cox_regression: [
		{ key: 'durationColumn', label: '生存时间变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'eventColumn', label: '事件指示变量（1=发生事件）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'predictorColumns', label: '协变量（可多选）', kind: 'multi', accept: 'any', required: true },
		{ key: 'eventValue', label: '事件取值（默认 1）', kind: 'groupValue', depends: 'eventColumn', optional: true }
	],
	kaplan_meier: [
		{ key: 'durationColumn', label: '生存时间变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'eventColumn', label: '事件指示变量', kind: 'column', accept: 'categorical', required: true },
		{ key: 'groupColumn', label: '分组变量（可选，用于组间 Log-rank）', kind: 'column', accept: 'categorical', optional: true },
		{ key: 'eventValue', label: '事件取值（默认 1）', kind: 'groupValue', depends: 'eventColumn', optional: true }
	],
	roc_auc: [
		{ key: 'outcomeColumn', label: '真实结局（二分类）', kind: 'column', accept: 'categorical', required: true },
		{ key: 'scoreColumn', label: '预测概率 / 评分变量', kind: 'column', accept: 'numeric', required: true },
		{ key: 'positiveClass', label: '阳性类别（可留空默认 1）', kind: 'groupValue', depends: 'outcomeColumn', optional: true }
	]
}

const dataset = ref(null)
const columns = ref([])
const previewRows = ref([])
const method = ref('independent_t')
const activePhase = ref(1)
const vars = ref({})
const engine = ref('python')
const pythonOnline = ref(false)
const running = ref(false)
const result = ref(null)
const resultId = ref('')
const explainText = ref('')
const explaining = ref(false)
let cloudId = ''
let pyId = ''

const phaseMethods = computed(() => STAT_METHODS.filter((m) => m.phase === activePhase.value))
const methodMeta = computed(() => STAT_METHODS.find((m) => m.value === method.value) || {})
const currentSlots = computed(() => METHOD_SLOTS[method.value] || [])
const pythonUsable = computed(() => pythonOnline.value && !!pyId)

const columnValues = computed(() => {
	const map = {}
	columns.value.forEach((c) => {
		const set = new Set()
		previewRows.value.forEach((r) => {
			const v = r[c.name]
			if (v !== null && v !== undefined && v !== '') set.add(String(v))
		})
		map[c.name] = [...set].slice(0, 30)
	})
	return map
})

const assumptionList = computed(() => {
	const a = result.value?.assumptions
	if (!a) return []
	if (Array.isArray(a)) return a
	if (Array.isArray(a.checks)) return a.checks
	if (Array.isArray(a.items)) return a.items
	return []
})
// 已在顶部指标卡 / 解读区展示的字段，详细区不再重复
const TOP_LEVEL_KEYS = new Set([
	'method', 'methodLabel', 'statistic', 'statisticName', 'pValue', 'df', 'ci95',
	'effectSize', 'n', 'assumptions', 'interpretation', 'engine', 'resultId'
])
const DETAIL_LABELS = {
	meanDiff: '均值差', meanDifference: '均值差', ci: '置信区间', ci95: '95%CI',
	oddsRatio: 'OR 值', or: 'OR 值', hr: 'HR 值', hazardRatio: '风险比',
	coefficients: '回归系数', pValues: 'P 值', logRankP: 'Log-rank P',
	auc: 'AUC', cutoff: '最佳截断值', sensitivity: '灵敏度', specificity: '特异度',
	tukey: 'Tukey 事后比较', groups: '各组统计', contingencyTable: '列联表',
	effectSize: '效应量', r: '相关系数', rho: '秩相关系数', n: '样本量',
	term: '变量', coef: '回归系数 β', se: '标准误', z: 'Z 值', t: 't 值', p: 'P 值',
	orCiLow: 'OR 95%CI 下限', orCiHigh: 'OR 95%CI 上限',
	hrCiLow: 'HR 95%CI 下限', hrCiHigh: 'HR 95%CI 上限',
	tp: '真阳性 TP', tn: '真阴性 TN', fp: '假阳性 FP', fn: '假阴性 FN',
	accuracy: '准确率', aic: 'AIC', r2: 'R²', adjR2: '调整 R²', bic: 'BIC', rmse: 'RMSE',
	medianSurvivalTime: '中位生存时间', events: '事件数', group: '组别',
	bestThreshold: '最佳阈值', testStatistic: '检验统计量',
	means: '各组均值', sd: '各组标准差', group1: '组 1', group2: '组 2',
	equalVariance: '方差齐性', statistic: '统计量', statisticName: '统计量名称',
	method: '方法', engine: '引擎', curves: '生存曲线分组'
}
function detailLabel(k) {
	return DETAIL_LABELS[k] || k
}
function cellText(v) {
	if (v === null || v === undefined || v === '') return '—'
	if (typeof v === 'object') return Array.isArray(v) ? `[${v.length} 项]` : JSON.stringify(v)
	if (typeof v === 'number') return fmt(v)
	return String(v)
}
const detailEntries = computed(() => {
	const d = result.value?.details
	if (!d || typeof d !== 'object') return []
	return Object.entries(d)
		.filter(([k, v]) => !TOP_LEVEL_KEYS.has(k) && v !== null && v !== undefined && v !== '' && typeof v !== 'object')
		.map(([k, v]) => ({ key: k, label: detailLabel(k), value: typeof v === 'number' ? fmt(v) : String(v) }))
})
// 对象数组 → 通用表格（仅取标量列，跳过嵌套数组/对象，避免把曲线点串成一长串）
const detailTables = computed(() => {
	const d = result.value?.details
	if (!d || typeof d !== 'object') return []
	const tables = []
	for (const [k, v] of Object.entries(d)) {
		if (TOP_LEVEL_KEYS.has(k) || !Array.isArray(v) || !v.length) continue
		if (!v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) continue
		const cols = [...new Set(
			v.flatMap((o) => Object.keys(o).filter((c) => o[c] === null || typeof o[c] !== 'object'))
		)]
		if (!cols.length) continue
		tables.push({
			key: k,
			label: detailLabel(k),
			columns: cols,
			rows: v.map((o) => cols.map((c) => o[c]))
		})
	}
	return tables
})
// 普通对象 → 一层键值（如混淆矩阵、logrank、各组均值/标准差）
const detailObjects = computed(() => {
	const d = result.value?.details
	if (!d || typeof d !== 'object') return []
	const out = []
	for (const [k, v] of Object.entries(d)) {
		if (TOP_LEVEL_KEYS.has(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue
		const rows = Object.entries(v)
			.filter(([, cv]) => cv === null || typeof cv !== 'object')
			.map(([ck, cv]) => ({ key: ck, label: detailLabel(ck), value: cellText(cv) }))
		if (rows.length) out.push({ key: k, label: detailLabel(k), rows })
	}
	return out
})

function columnOptions(slot) {
	let opts = columns.value
	if (slot.accept === 'numeric') opts = opts.filter((c) => c.type === 'numeric')
	else if (slot.accept === 'categorical') opts = opts.filter((c) => ['categorical', 'boolean', 'text'].includes(c.type))
	if (!opts.length) opts = columns.value // 类型缺失时兜底，避免无法选择
	return opts
}
function groupValueOptions(slot) {
	const dep = slot.depends
	return (dep && columnValues.value[dep]) || []
}
function onColumnPick(slot, e) {
	const opts = columnOptions(slot)
	const c = opts[e.detail.value]
	if (c) vars.value[slot.key] = c.name
}
function onGroupValuePick(slot, e) {
	const opts = groupValueOptions(slot)
	if (opts[e.detail.value] !== undefined) vars.value[slot.key] = opts[e.detail.value]
}
function toggleMulti(key, name) {
	const arr = vars.value[key] || []
	const i = arr.indexOf(name)
	if (i >= 0) arr.splice(i, 1)
	else arr.push(name)
	vars.value[key] = [...arr]
}
function selectMethod(m) {
	method.value = m.value
	vars.value = {}
	if (m.phase === 2 && !pyId) {
		engine.value = 'cloud'
	} else if (pythonUsable.value) {
		engine.value = 'python'
	} else {
		engine.value = 'cloud'
	}
}

function fmt(v) {
	if (v === null || v === undefined || v === '') return '—'
	const n = Number(v)
	if (Number.isNaN(n)) return String(v)
	if (Math.abs(n) >= 10000 || (Math.abs(n) < 0.001 && n !== 0)) return n.toExponential(3)
	return n.toFixed(4).replace(/\.?0+$/, '')
}
function fmtP(p) {
	if (p === null || p === undefined) return '—'
	const n = Number(p)
	if (Number.isNaN(n)) return String(p)
	if (n < 0.001) return '< 0.001'
	return n.toFixed(4)
}
function pClass(p) {
	if (p === null || p === undefined) return ''
	return Number(p) < 0.05 ? 'p-sig' : 'p-ns'
}
function ciText(ci) {
	if (!ci) return ''
	if (Array.isArray(ci) && ci.length === 2) return `[${fmt(ci[0])}, ${fmt(ci[1])}]`
	if (typeof ci === 'object' && ci.lower != null) return `[${fmt(ci.lower)}, ${fmt(ci.upper)}]`
	return ''
}
function sigHint(p) {
	if (p === null || p === undefined) return '未返回 P 值，请核对数据与方法是否匹配。'
	if (Number(p) < 0.001) return 'P < 0.001：在 α=0.05 水准下，差异/关联具有高度统计学意义（仍需结合效应量与临床意义判断）。'
	if (Number(p) < 0.05) return 'P < 0.05：在 α=0.05 水准下，差异/关联具有统计学意义（相关不等于因果，需结合设计与偏倚）。'
	return 'P ≥ 0.05：在 α=0.05 水准下，尚不能认为存在统计学差异/关联；阴性结果不等于“无效应”，需关注检验效能与样本量。'
}

function buildVariables() {
	const out = {}
	currentSlots.value.forEach((s) => {
		const v = vars.value[s.key]
		if (s.kind === 'multi') {
			if (Array.isArray(v) && v.length) out[s.key] = v
		} else if (v !== '' && v !== null && v !== undefined) {
			out[s.key] = v
		}
	})
	return out
}
function validate() {
	for (const s of currentSlots.value) {
		if (!s.required) continue
		const v = vars.value[s.key]
		const empty = s.kind === 'multi' ? !Array.isArray(v) || !v.length : v === '' || v === null || v === undefined
		if (empty) {
			uni.showToast({ title: `请完善：${s.label.replace(/（.*?）/g, '')}`, icon: 'none' })
			return false
		}
	}
	if (engine.value === 'python' && !pyId) {
		uni.showToast({ title: '本地 Python 服务未连接，请改用云端引擎或启动服务', icon: 'none' })
		return false
	}
	return true
}

function normalize(raw, eng) {
	if (!raw || typeof raw !== 'object') return {}
	return {
		method: raw.method,
		methodLabel: raw.methodLabel || raw.method_label,
		statistic: raw.statistic,
		statisticName: raw.statisticName || raw.statistic_name,
		pValue: raw.pValue ?? raw.p_value,
		df: raw.df,
		ci95: raw.ci95 ?? raw.ci,
		effectSize: raw.effectSize ?? raw.effect_size ?? raw.cramersV ?? raw.oddsRatio ?? raw.r ?? raw.rho,
		n: raw.n ?? raw.sampleSize ?? raw.sample_size,
		assumptions: raw.assumptions,
		interpretation: raw.interpretation,
		details: raw.details ?? raw.raw_result ?? raw,
		engine: eng
	}
}

async function run() {
	if (running.value || !validate()) return
	running.value = true
	result.value = null
	resultId.value = ''
	explainText.value = ''
	try {
		const variables = buildVariables()
		const task = await analysisApi.createTask({ datasetId: cloudId, method: method.value, variables })
		const taskId = task.taskId

		if (engine.value === 'python' && pyId) {
			const raw = await pythonApi.runTest({ datasetId: pyId, method: method.value, variables, options: {} })
			const norm = normalize(raw, 'python')
			try {
				const saved = await analysisApi.saveResult({ taskId, result: raw, engine: 'python' })
				resultId.value = saved.resultId
			} catch (e) {
				// 入库失败不影响结果展示
				console.warn('saveResult failed', e)
			}
			norm.resultId = resultId.value
			result.value = norm
		} else {
			const runRes = await analysisApi.runTask(taskId)
			const norm = normalize(runRes.result, 'node-mr-common')
			resultId.value = runRes.resultId
			norm.resultId = resultId.value
			result.value = norm
		}
		uni.pageScrollTo({ scrollTop: 9999, duration: 300 })
	} catch (e) {
		uni.showModal({
			title: '统计计算失败',
			content: e.message || '请检查变量选择、分组取值与数据格式是否匹配。',
			showCancel: false
		})
	} finally {
		running.value = false
	}
}

async function doExplain() {
	if (!resultId.value || explaining.value) return
	explaining.value = true
	try {
		const res = await analysisApi.explain(resultId.value)
		explainText.value = res.aiExplanation || res.ai_explanation || 'AI 未返回解读内容。'
	} catch (e) {
		uni.showToast({ title: e.message || 'AI 解读失败（可能未配置 DeepSeek Key）', icon: 'none' })
	} finally {
		explaining.value = false
	}
}

async function loadTaskBack(taskId) {
	try {
		const task = await analysisApi.getTask(taskId)
		if (task?.payload?.method) {
			method.value = task.payload.method
			activePhase.value = STAT_METHODS.find((m) => m.value === task.payload.method)?.phase || 1
			vars.value = task.payload.variables || {}
		}
		if (task?.result_id) {
			const r = await analysisApi.getResult(task.result_id)
			result.value = normalize(r.raw_result || r, r.engine)
			resultId.value = r._id
			explainText.value = r.ai_explanation || ''
		}
	} catch (e) {}
}

onLoad(async (options) => {
	cloudId = options.id || ''
	pyId = options.pyId || ''
	try {
		const detail = await datasetApi.getDetail(cloudId)
		dataset.value = detail
		columns.value = detail?.columns || []
	} catch (e) {}
	try {
		const preview = await datasetApi.getPreview(cloudId, { pageSize: 100 })
		previewRows.value = preview?.rows || []
	} catch (e) {}
	try {
		const health = await pythonApi.health()
		pythonOnline.value = health?.status === 'ok'
	} catch (e) {
		pythonOnline.value = false
	}
	engine.value = pythonUsable.value ? 'python' : 'cloud'
	if (options.taskId) loadTaskBack(options.taskId)
})
</script>

<style lang="scss" scoped>
.ds-bar { display: flex; align-items: center; }
.ds-bar-name { flex: 1; min-width: 0; font-size: 27rpx; font-weight: 600; color: #1e2d2a; margin: 0 14rpx; }
.ds-bar-meta { font-size: 22rpx; color: #8fa09c; flex-shrink: 0; }
.phase-tabs { display: flex; gap: 14rpx; margin-bottom: 18rpx; }
.phase-tab { flex: 1; text-align: center; height: 64rpx; line-height: 64rpx; border-radius: 12rpx; background: #f1f6f4; font-size: 24rpx; color: #556763; }
.phase-tab.is-on { background: #e3f5f1; color: #147a6e; font-weight: 600; }
.method-grid { display: flex; flex-wrap: wrap; gap: 14rpx; }
.method-chip { position: relative; width: calc(50% - 7rpx); box-sizing: border-box; border: 1rpx solid #e0eae7; border-radius: 16rpx; padding: 18rpx 20rpx; background: #fff; }
.method-chip.is-on { border-color: #2fb8a6; background: #f0faf7; box-shadow: 0 0 0 2rpx rgba(47,184,166,.15); }
.method-chip.is-locked { opacity: .75; }
.method-label { display: block; font-size: 25rpx; font-weight: 600; color: #1e2d2a; padding-right: 70rpx; }
.method-data { display: block; font-size: 20rpx; color: #8fa09c; margin-top: 6rpx; }
.method-badge { position: absolute; top: 14rpx; right: 14rpx; font-size: 18rpx; color: #8e7cc3; background: #f1eefb; border-radius: 6rpx; padding: 2rpx 10rpx; }
.slot-block { margin-bottom: 22rpx; }
.slot-label { display: flex; align-items: center; font-size: 24rpx; color: #3a4d49; margin-bottom: 12rpx; }
.slot-req { color: #d96557; margin-left: 6rpx; }
.slot-opt { font-size: 19rpx; color: #a7b5b1; margin-left: 10rpx; }
.picker-box { display: flex; align-items: center; justify-content: space-between; min-height: 80rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; font-size: 25rpx; color: #1e2d2a; }
.picker-box.is-placeholder { color: #a7b5b1; }
.multi-chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.pick-chip { display: inline-flex; align-items: center; height: 58rpx; padding: 0 20rpx; border-radius: 999rpx; border: 1rpx solid #d8e4e0; background: #fff; font-size: 23rpx; color: #556763; }
.pick-chip.is-on { background: #2fb8a6; border-color: #2fb8a6; color: #fff; }
.pick-chip text { margin-left: 6rpx; }
.group-value-row { display: flex; gap: 14rpx; }
.gv-picker { flex: 1; }
.gv-input { flex: 1; min-width: 0; height: 80rpx; padding: 0 24rpx; border: 1rpx solid #dce7e3; border-radius: 14rpx; background: #fbfdfc; font-size: 25rpx; color: #1e2d2a; box-sizing: border-box; }
.ph { color: #a7b5b1; }
.engine-options { display: flex; flex-direction: column; gap: 14rpx; }
.engine-opt { display: flex; align-items: flex-start; padding: 20rpx 22rpx; border: 1rpx solid #e0eae7; border-radius: 16rpx; }
.engine-opt.is-on { border-color: #2fb8a6; background: #f4fbF9; }
.engine-opt.is-disabled { opacity: .6; }
.engine-radio { width: 34rpx; height: 34rpx; border-radius: 50%; border: 2rpx solid #c4d2ce; margin-top: 4rpx; margin-right: 16rpx; flex-shrink: 0; position: relative; }
.engine-radio.is-on { border-color: #2fb8a6; }
.engine-radio.is-on::after { content: ''; position: absolute; width: 16rpx; height: 16rpx; border-radius: 50%; background: #2fb8a6; top: 7rpx; left: 7rpx; }
.engine-body { flex: 1; }
.engine-name { display: block; font-size: 26rpx; font-weight: 600; color: #1e2d2a; }
.engine-desc { display: block; font-size: 21rpx; color: #8fa09c; line-height: 1.5; margin-top: 6rpx; }
.engine-state { font-size: 20rpx; flex-shrink: 0; margin-left: 12rpx; }
.engine-state.ok { color: #3fa97a; }
.engine-state.off { color: #d9932b; }
.engine-warn { display: flex; align-items: flex-start; gap: 10rpx; margin-top: 16rpx; font-size: 22rpx; color: #b07a1e; line-height: 1.5; }
.run-wrap { margin: 8rpx 0 24rpx; }
.run-btn { width: 100%; height: 92rpx; font-size: 29rpx; }
.run-btn.is-disabled { opacity: .6; }
.result-head { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 20rpx; }
.result-method { display: block; font-size: 31rpx; font-weight: 700; color: #1e2d2a; }
.result-engine { display: block; font-size: 21rpx; color: #8fa09c; margin-top: 6rpx; }
.metric-grid { display: flex; flex-wrap: wrap; gap: 14rpx; }
.m-item { width: calc(33.333% - 10rpx); box-sizing: border-box; background: #f8fbfa; border: 1rpx solid #e4eeeb; border-radius: 14rpx; padding: 18rpx 16rpx; display: flex; flex-direction: column; }
.m-item--wide { width: 100%; }
.m-k { font-size: 20rpx; color: #8fa09c; }
.m-v { font-size: 30rpx; font-weight: 700; color: #1e2d2a; margin-top: 6rpx; font-variant-numeric: tabular-nums; word-break: break-all; }
.p-sig { color: #3fa97a; }
.p-ns { color: #6fa8c9; }
.sig-bar { display: flex; align-items: flex-start; gap: 10rpx; margin-top: 18rpx; padding: 18rpx 20rpx; border-radius: 14rpx; font-size: 23rpx; line-height: 1.6; background: #f4f8f7; color: #556763; }
.sig-bar.p-sig { background: #eef8f3; color: #2c7a57; }
.sig-bar.p-ns { background: #eef5fa; color: #3a6b8c; }
.result-block { margin-top: 26rpx; }
.assump-item { display: flex; align-items: flex-start; gap: 12rpx; padding: 12rpx 0; }
.assump-body { flex: 1; }
.assump-name { display: block; font-size: 24rpx; font-weight: 600; color: #3a4d49; }
.assump-msg { display: block; font-size: 22rpx; color: #8fa09c; line-height: 1.5; margin-top: 4rpx; }
.interpretation { display: block; font-size: 25rpx; color: #41544f; line-height: 1.8; background: #f8fbfa; border-radius: 14rpx; padding: 20rpx 24rpx; }
.detail-row { display: flex; padding: 12rpx 0; border-bottom: 1rpx solid #f0f5f3; font-size: 23rpx; }
.detail-k { width: 240rpx; color: #8fa09c; flex-shrink: 0; }
.detail-v { flex: 1; color: #1e2d2a; word-break: break-all; }
.ai-block { margin-top: 28rpx; border: 1rpx solid #cfe9e2; border-radius: 18rpx; padding: 24rpx; background: linear-gradient(135deg, #f4fbF9, #eef7f4); }
.ai-head { display: flex; align-items: center; margin-bottom: 14rpx; }
.ai-title { font-size: 27rpx; font-weight: 700; color: #147a6e; margin-left: 10rpx; }
.ai-empty text { display: block; font-size: 23rpx; color: #5a706a; line-height: 1.7; }
.ai-btn { margin-top: 18rpx; }
.ai-btn.is-disabled { opacity: .5; }
.ai-text { display: block; font-size: 25rpx; color: #2c3e3a; line-height: 1.9; white-space: pre-wrap; }
.empty-inline { font-size: 24rpx; color: #8fa09c; padding: 10rpx 0; }
.table-scroll { width: 100%; margin-top: 12rpx; }
.data-table { display: inline-block; min-width: 100%; border: 1rpx solid #e4eeeb; border-radius: 12rpx; overflow: hidden; }
.dt-row { display: flex; border-bottom: 1rpx solid #eef4f2; }
.dt-row:last-child { border-bottom: none; }
.dt-head { background: #f0faf7; }
.dt-cell { flex: 1; min-width: 120rpx; padding: 14rpx 16rpx; font-size: 22rpx; color: #3a4d49; box-sizing: border-box; word-break: break-all; }
.dt-cell--head { font-weight: 600; color: #147a6e; }
</style>
