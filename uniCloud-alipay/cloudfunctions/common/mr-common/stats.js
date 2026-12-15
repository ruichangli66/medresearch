'use strict'

/**
 * 真实统计计算引擎（零第三方依赖，云函数可直接运行）。
 * 这是 Python 统计服务不可用时的云端兜底引擎，所有数字均由本文件数学计算得出，
 * AI 不生成任何统计结果。主引擎仍为 Python（Pandas/SciPy/Statsmodels）。
 *
 * 覆盖：描述统计、独立/配对 t、ANOVA、卡方、Fisher、Mann-Whitney、
 *      Wilcoxon、Pearson、Spearman、Levene 方差齐性、前提检查。
 */

/* ================= 数值基础函数 ================= */

function erf(x) {
	const sign = x < 0 ? -1 : 1
	x = Math.abs(x)
	const a1 = 0.254829592,
		a2 = -0.284496736,
		a3 = 1.421413741,
		a4 = -1.453152027,
		a5 = 1.061405429,
		p = 0.3275911
	const t = 1 / (1 + p * x)
	const y =
		1 -
		(((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-x * x)
	return sign * y
}

function normalCDF(x) {
	return 0.5 * (1 + erf(x / Math.SQRT2))
}

function normalInv(p) {
	if (p <= 0) return -Infinity
	if (p >= 1) return Infinity
	let lo = -12,
		hi = 12
	for (let i = 0; i < 120; i++) {
		const mid = (lo + hi) / 2
		if (normalCDF(mid) < p) lo = mid
		else hi = mid
	}
	return (lo + hi) / 2
}

function logGamma(z) {
	const c = [
		0.99999999999980993, 676.5203681218851, -1259.1392167224028,
		771.32342877765313, -176.61502916214059, 12.507343278686905,
		-0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
	]
	if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z)
	z -= 1
	let x = c[0]
	for (let i = 1; i < c.length; i++) x += c[i] / (z + i)
	const t = z + 7.5
	return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x)
}

function gammaQ(a, x) {
	const b = x + 1 - a
	const FPMIN = 1e-30
	let c = 1e30,
		d = 1 / b,
		h = d
	for (let i = 1; i <= 200; i++) {
		const an = -i * (i - a)
		let bb = b + 2 * i
		d = an * d + bb
		if (Math.abs(d) < FPMIN) d = FPMIN
		c = bb + an / c
		if (Math.abs(c) < FPMIN) c = FPMIN
		d = 1 / d
		const del = d * c
		h *= del
		if (Math.abs(del - 1) < 1e-12) break
	}
	return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h
}

function gammaP(a, x) {
	if (x <= 0) return 0
	if (x < a + 1) {
		let ap = a,
			sum = 1 / a,
			del = sum
		for (let n = 1; n < 300; n++) {
			ap++
			del *= x / ap
			sum += del
			if (Math.abs(del) < Math.abs(sum) * 1e-12) break
		}
		return sum * Math.exp(-x + a * Math.log(x) - logGamma(a))
	}
	return 1 - gammaQ(a, x)
}

function betaCF(a, b, x) {
	const MAXIT = 300,
		EPS = 3e-12,
		FPMIN = 1e-30
	const qab = a + b,
		qap = a + 1,
		qam = a - 1
	let c = 1
	let d = 1 - (qab * x) / qap
	if (Math.abs(d) < FPMIN) d = FPMIN
	d = 1 / d
	let h = d
	for (let m = 1; m <= MAXIT; m++) {
		const m2 = 2 * m
		let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2))
		d = 1 + aa * d
		if (Math.abs(d) < FPMIN) d = FPMIN
		c = 1 + aa / c
		if (Math.abs(c) < FPMIN) c = FPMIN
		d = 1 / d
		h *= d * c
		aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2))
		d = 1 + aa * d
		if (Math.abs(d) < FPMIN) d = FPMIN
		c = 1 + aa / c
		if (Math.abs(c) < FPMIN) c = FPMIN
		d = 1 / d
		const del = d * c
		h *= del
		if (Math.abs(del - 1) < EPS) break
	}
	return h
}

function betaInc(a, b, x) {
	if (x <= 0) return 0
	if (x >= 1) return 1
	const bt = Math.exp(
		logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
	)
	if (x < (a + 1) / (a + b + 2)) return (bt * betaCF(a, b, x)) / a
	return 1 - (bt * betaCF(b, a, 1 - x)) / b
}

function tCDF(t, df) {
	const x = df / (df + t * t)
	const ib = betaInc(df / 2, 0.5, x)
	return t >= 0 ? 1 - 0.5 * ib : 0.5 * ib
}

function tPValueTwoSided(t, df) {
	return betaInc(df / 2, 0.5, df / (df + t * t))
}

function tQuantile(p, df) {
	let lo = -100,
		hi = 100
	for (let i = 0; i < 120; i++) {
		const mid = (lo + hi) / 2
		if (tCDF(mid, df) < p) lo = mid
		else hi = mid
	}
	return (lo + hi) / 2
}

function fPValue(F, d1, d2) {
	const x = (d1 * F) / (d1 * F + d2)
	return 1 - betaInc(d1 / 2, d2 / 2, x)
}

function chi2PValue(chi2, df) {
	return 1 - gammaP(df / 2, chi2 / 2)
}

function logComb(n, k) {
	if (k < 0 || k > n) return -Infinity
	return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1)
}

/* ================= 基础统计 ================= */

function toNumbers(arr) {
	return (arr || [])
		.map((v) => (v === null || v === undefined || v === '' ? NaN : Number(v)))
		.filter((v) => !Number.isNaN(v))
}

function mean(x) {
	return x.reduce((a, b) => a + b, 0) / x.length
}

function variance(x, ddof = 1) {
	if (x.length <= ddof) return 0
	const m = mean(x)
	return x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - ddof)
}

function sd(x, ddof = 1) {
	return Math.sqrt(variance(x, ddof))
}

function quantile(sorted, q) {
	const n = sorted.length
	if (!n) return NaN
	const pos = (n - 1) * q
	const base = Math.floor(pos)
	const rest = pos - base
	return sorted[base] + (sorted[base + 1] !== undefined ? (sorted[base + 1] - sorted[base]) * rest : 0)
}

function describe(values) {
	const raw = values || []
	const x = toNumbers(raw)
	const n = x.length
	if (!n) return { n: 0, missing: raw.length }
	const sorted = [...x].sort((a, b) => a - b)
	const m = mean(x)
	const s = sd(x)
	return {
		n,
		missing: raw.length - n,
		mean: round(m, 6),
		sd: round(s, 6),
		variance: round(variance(x), 6),
		median: round(quantile(sorted, 0.5), 6),
		q1: round(quantile(sorted, 0.25), 6),
		q3: round(quantile(sorted, 0.75), 6),
		min: round(sorted[0], 6),
		max: round(sorted[n - 1], 6),
		cv: m !== 0 ? round(s / Math.abs(m), 6) : null
	}
}

function round(v, d = 4) {
	if (v === null || v === undefined || Number.isNaN(v)) return null
	const f = 10 ** d
	return Math.round(v * f) / f
}

/** 平均秩（结取平均秩），用于 Mann-Whitney / Spearman */
function averageRanks(values) {
	const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
	const ranks = new Array(values.length)
	let i = 0
	while (i < indexed.length) {
		let j = i
		while (j < indexed.length && indexed[j].v === indexed[i].v) j++
		const avgRank = (i + 1 + j) / 2
		for (let k = i; k < j; k++) ranks[indexed[k].i] = avgRank
		i = j
	}
	return ranks
}

/* ================= 推断检验 ================= */

/** 独立样本 t 检验（默认 Welch，不要求方差齐性） */
function tTestIndependent(xRaw, yRaw, options = {}) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const nx = x.length,
		ny = y.length
	if (nx < 2 || ny < 2) throw new Error('每组至少需要 2 个有效观测')
	const mx = mean(x),
		my = mean(y)
	const vx = variance(x),
		vy = variance(y)
	const equalVar = !!options.equalVar
	let t, df, se
	if (equalVar) {
		const sp2 = ((nx - 1) * vx + (ny - 1) * vy) / (nx + ny - 2)
		se = Math.sqrt(sp2 * (1 / nx + 1 / ny))
		t = (mx - my) / se
		df = nx + ny - 2
	} else {
		se = Math.sqrt(vx / nx + vy / ny)
		t = (mx - my) / se
		df =
			(vx / nx + vy / ny) ** 2 /
			((vx / nx) ** 2 / (nx - 1) + (vy / ny) ** 2 / (ny - 1))
	}
	const p = tPValueTwoSided(t, df)
	const tcrit = tQuantile(0.975, df)
	const diff = mx - my
	return {
		method: equalVar ? '独立样本 t 检验（等方差）' : '独立样本 t 检验（Welch 校正）',
		methodKey: 'independent_t',
		n: { group1: nx, group2: ny },
		means: { group1: round(mx), group2: round(my) },
		sd: { group1: round(Math.sqrt(vx)), group2: round(Math.sqrt(vy)) },
		statistic: round(t, 4),
		statisticName: 't',
		df: round(df, 3),
		pValue: round(p, 6),
		ci95: [round(diff - tcrit * se, 4), round(diff + tcrit * se, 4)],
		meanDifference: round(diff, 4),
		assumptions: checkAssumptions({ type: 'two_group', x, y }),
		interpretation: interpretP(p, `两组均值差异的 t 检验（t=${round(t, 3)}，df=${round(df, 2)}）`),
		engine: 'node-mr-common'
	}
}

/** 配对样本 t 检验 */
function tTestPaired(xRaw, yRaw) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const n = Math.min(x.length, y.length)
	if (n < 2) throw new Error('配对样本至少需要 2 对有效观测')
	const d = []
	for (let i = 0; i < n; i++) d.push(x[i] - y[i])
	const md = mean(d),
		sdD = sd(d)
	const t = md / (sdD / Math.sqrt(n))
	const df = n - 1
	const p = tPValueTwoSided(t, df)
	const tcrit = tQuantile(0.975, df)
	const se = sdD / Math.sqrt(n)
	return {
		method: '配对样本 t 检验',
		methodKey: 'paired_t',
		n: { pairs: n },
		meanDifference: round(md, 4),
		sdDifference: round(sdD, 4),
		statistic: round(t, 4),
		statisticName: 't',
		df,
		pValue: round(p, 6),
		ci95: [round(md - tcrit * se, 4), round(md + tcrit * se, 4)],
		assumptions: checkAssumptions({ type: 'paired', d }),
		interpretation: interpretP(p, `配对差值均值的 t 检验（t=${round(t, 3)}，df=${df}）`),
		engine: 'node-mr-common'
	}
}

/** 单因素方差分析 */
function anova(groupsRaw) {
	const groups = groupsRaw.map(toNumbers).filter((g) => g.length >= 2)
	const k = groups.length
	if (k < 2) throw new Error('至少需要 2 组，每组至少 2 个观测')
	const ns = groups.map((g) => g.length)
	const N = ns.reduce((a, b) => a + b, 0)
	const grand = mean(groups.flat())
	const means = groups.map(mean)
	const ssBetween = groups.reduce((s, g, i) => s + g.length * (means[i] - grand) ** 2, 0)
	const ssWithin = groups.reduce(
		(s, g) => s + g.reduce((acc, v) => acc + (v - mean(g)) ** 2, 0),
		0
	)
	const dfB = k - 1,
		dfW = N - k
	const msB = ssBetween / dfB,
		msW = ssWithin / dfW
	const F = msB / msW
	const p = fPValue(F, dfB, dfW)
	return {
		method: '单因素方差分析（One-way ANOVA）',
		methodKey: 'anova',
		n: { groups: k, total: N },
		groupMeans: means.map((m) => round(m)),
		statistic: round(F, 4),
		statisticName: 'F',
		df: [dfB, dfW],
		pValue: round(p, 6),
		ssBetween: round(ssBetween, 4),
		ssWithin: round(ssWithin, 4),
		assumptions: checkAssumptions({ type: 'multi_group', groups }),
		interpretation: interpretP(p, `多组均值比较的方差分析（F=${round(F, 3)}，df=${dfB},${dfW}）。ANOVA 显著仅说明至少两组不同，具体两两比较需事后检验（如 Tukey HSD）。`),
		engine: 'node-mr-common'
	}
}

/** 卡方检验（传入二维列联表，行=分组，列=类别） */
function chiSquare(matrix) {
	const rows = matrix.length,
		cols = matrix[0].length
	const rowTotals = matrix.map((r) => r.reduce((a, b) => a + b, 0))
	const colTotals = Array.from({ length: cols }, (_, j) =>
		matrix.reduce((s, r) => s + r[j], 0)
	)
	const total = rowTotals.reduce((a, b) => a + b, 0)
	let chi2 = 0
	const expected = []
	let minExpected = Infinity
	for (let i = 0; i < rows; i++) {
		expected[i] = []
		for (let j = 0; j < cols; j++) {
			const e = (rowTotals[i] * colTotals[j]) / total
			expected[i][j] = round(e, 3)
			minExpected = Math.min(minExpected, e)
			chi2 += (matrix[i][j] - e) ** 2 / e
		}
	}
	const df = (rows - 1) * (cols - 1)
	const p = chi2PValue(chi2, df)
	const k = Math.min(rows, cols) - 1
	const cramersV = Math.sqrt(chi2 / (total * k))
	const warnings = []
	if (minExpected < 5) warnings.push(`存在期望频数 < 5（最小 ${round(minExpected, 2)}），建议使用 Fisher 精确检验或合并类别`)
	return {
		method: 'Pearson 卡方检验',
		methodKey: 'chi_square',
		n: { total },
		statistic: round(chi2, 4),
		statisticName: 'χ²',
		df,
		pValue: round(p, 6),
		cramersV: round(cramersV, 4),
		expected: expected,
		warnings,
		interpretation: interpretP(p, `分类变量独立性的卡方检验（χ²=${round(chi2, 3)}，df=${df}）`),
		engine: 'node-mr-common'
	}
}

/** Fisher 精确检验（2×2 表，双侧） */
function fisherExact(a, b, c, d) {
	const r1 = a + b,
		r2 = c + d,
		col1 = a + c,
		n = r1 + r2
	const lo = Math.max(0, col1 - r2),
		hi = Math.min(r1, col1)
	const hyperP = (k) =>
		Math.exp(logComb(r1, k) + logComb(r2, col1 - k) - logComb(n, col1))
	const pObs = hyperP(a)
	let p = 0
	for (let k = lo; k <= hi; k++) {
		const pk = hyperP(k)
		if (pk <= pObs + 1e-12) p += pk
	}
	const oddsRatio = a * d === 0 || b * c === 0 ? null : (a * d) / (b * c)
	return {
		method: 'Fisher 精确检验（2×2，双侧）',
		methodKey: 'fisher',
		n: { total: n },
		table: [
			[a, b],
			[c, d]
		],
		statistic: round(oddsRatio, 4),
		statisticName: 'OR',
		pValue: round(Math.min(1, p), 6),
		oddsRatio: oddsRatio === null ? null : round(oddsRatio, 4),
		interpretation: interpretP(p, '小样本 2×2 表的 Fisher 精确检验（不依赖渐近分布）'),
		engine: 'node-mr-common'
	}
}

/** Mann-Whitney U 检验（两独立样本，结校正 + 连续性校正正态近似） */
function mannWhitney(xRaw, yRaw) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const n1 = x.length,
		n2 = y.length
	const all = [...x, ...y]
	const ranks = averageRanks(all)
	const r1 = ranks.slice(0, n1).reduce((a, b) => a + b, 0)
	const u1 = r1 - (n1 * (n1 + 1)) / 2
	const u2 = n1 * n2 - u1
	const U = Math.min(u1, u2)
	// 结校正
	const sorted = [...all].sort((a, b) => a - b)
	let tieSum = 0
	let i = 0
	while (i < sorted.length) {
		let j = i
		while (j < sorted.length && sorted[j] === sorted[i]) j++
		const t = j - i
		tieSum += t ** 3 - t
		i = j
	}
	const N = n1 + n2
	const meanU = (n1 * n2) / 2
	const varU =
		(n1 * n2) / 12 * (N + 1 - tieSum / (N * (N - 1)))
	const z = (U - meanU + (U < meanU ? 0.5 : -0.5)) / Math.sqrt(varU)
	const p = 2 * (1 - normalCDF(Math.abs(z)))
	return {
		method: 'Mann-Whitney U 检验（Wilcoxon 秩和）',
		methodKey: 'mannwhitney',
		n: { group1: n1, group2: n2 },
		statistic: round(U, 2),
		statisticName: 'U',
		z: round(z, 4),
		pValue: round(p, 6),
		interpretation: interpretP(p, `两独立样本分布差异的非参数检验（U=${round(U, 1)}，z=${round(z, 3)}）`),
		engine: 'node-mr-common'
	}
}

/** Wilcoxon 符号秩检验（配对样本，非参数） */
function wilcoxonPaired(xRaw, yRaw) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const n0 = Math.min(x.length, y.length)
	const diffs = []
	for (let i = 0; i < n0; i++) {
		const d = x[i] - y[i]
		if (d !== 0) diffs.push(d)
	}
	const n = diffs.length
	if (n < 5) throw new Error('非零配对差值少于 5 对，Wilcoxon 检验结果不稳定')
	const absRanks = averageRanks(diffs.map((d) => Math.abs(d)))
	let wPlus = 0,
		wMinus = 0
	diffs.forEach((d, i) => {
		if (d > 0) wPlus += absRanks[i]
		else wMinus += absRanks[i]
	})
	const W = Math.min(wPlus, wMinus)
	const meanW = (n * (n + 1)) / 4
	const varW = (n * (n + 1) * (2 * n + 1)) / 24
	const z = (W - meanW + (W < meanW ? 0.5 : -0.5)) / Math.sqrt(varW)
	const p = 2 * (1 - normalCDF(Math.abs(z)))
	return {
		method: 'Wilcoxon 符号秩检验',
		methodKey: 'wilcoxon',
		n: { pairs: n },
		statistic: round(W, 2),
		statisticName: 'W',
		z: round(z, 4),
		pValue: round(p, 6),
		interpretation: interpretP(p, `配对差值的非参数检验（W=${round(W, 1)}，z=${round(z, 3)}）`),
		engine: 'node-mr-common'
	}
}

/** Pearson 相关 */
function pearson(xRaw, yRaw) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const n = Math.min(x.length, y.length)
	if (n < 3) throw new Error('相关分析至少需要 3 对观测')
	const mx = mean(x.slice(0, n)),
		my = mean(y.slice(0, n))
	let cov = 0,
		vx = 0,
		vy = 0
	for (let i = 0; i < n; i++) {
		cov += (x[i] - mx) * (y[i] - my)
		vx += (x[i] - mx) ** 2
		vy += (y[i] - my) ** 2
	}
	const r = cov / Math.sqrt(vx * vy)
	const t = r * Math.sqrt((n - 2) / (1 - r * r))
	const p = tPValueTwoSided(t, n - 2)
	return {
		method: 'Pearson 积差相关分析',
		methodKey: 'pearson',
		n: { pairs: n },
		statistic: round(r, 4),
		statisticName: 'r',
		df: n - 2,
		pValue: round(p, 6),
		ci95: fisherZCI(r, n),
		interpretation: interpretCorr(r, p, 'Pearson 线性相关'),
		engine: 'node-mr-common'
	}
}

/** Spearman 秩相关 */
function spearman(xRaw, yRaw) {
	const x = toNumbers(xRaw),
		y = toNumbers(yRaw)
	const n = Math.min(x.length, y.length)
	const rx = averageRanks(x.slice(0, n))
	const ry = averageRanks(y.slice(0, n))
	const mx = mean(rx),
		my = mean(ry)
	let cov = 0,
		vx = 0,
		vy = 0
	for (let i = 0; i < n; i++) {
		cov += (rx[i] - mx) * (ry[i] - my)
		vx += (rx[i] - mx) ** 2
		vy += (ry[i] - my) ** 2
	}
	const rho = cov / Math.sqrt(vx * vy)
	const t = rho * Math.sqrt((n - 2) / (1 - rho * rho))
	const p = tPValueTwoSided(t, n - 2)
	return {
		method: 'Spearman 秩相关分析',
		methodKey: 'spearman',
		n: { pairs: n },
		statistic: round(rho, 4),
		statisticName: 'ρ',
		df: n - 2,
		pValue: round(p, 6),
		interpretation: interpretCorr(rho, p, 'Spearman 单调相关'),
		engine: 'node-mr-common'
	}
}

function fisherZCI(r, n) {
	if (Math.abs(r) >= 1) return [round(r), round(r)]
	const z = 0.5 * Math.log((1 + r) / (1 - r))
	const se = 1 / Math.sqrt(n - 3)
	const lo = z - 1.96 * se,
		hi = z + 1.96 * se
	const back = (zz) => (Math.exp(2 * zz) - 1) / (Math.exp(2 * zz) + 1)
	return [round(back(lo), 4), round(back(hi), 4)]
}

/* ================= 前提检查 ================= */

/** Levene 方差齐性检验（基于中位数，Brown-Forsythe 稳健版本） */
function levene(groupsRaw) {
	const groups = groupsRaw.map(toNumbers)
	const medians = groups.map((g) => {
		const s = [...g].sort((a, b) => a - b)
		return quantile(s, 0.5)
	})
	const z = groups.map((g, i) => g.map((v) => Math.abs(v - medians[i])))
	const k = groups.length
	const N = groups.reduce((s, g) => s + g.length, 0)
	const zMeans = z.map(mean)
	const grandZ = mean(z.flat())
	const ssB = z.reduce((s, g, i) => s + g.length * (zMeans[i] - grandZ) ** 2, 0)
	const ssW = z.reduce(
		(s, g, i) => s + g.reduce((acc, v) => acc + (v - zMeans[i]) ** 2, 0),
		0
	)
	const F = (ssB / (k - 1)) / (ssW / (N - k))
	const p = fPValue(F, k - 1, N - k)
	return { statistic: round(F, 4), pValue: round(p, 6), equalVariance: p >= 0.05 }
}

/** 偏度（用于判断分布形态，不替代正式正态检验） */
function skewness(xRaw) {
	const x = toNumbers(xRaw)
	const n = x.length
	if (n < 3) return null
	const m = mean(x),
		s = sd(x)
	if (s === 0) return 0
	const g1 = (x.reduce((a, v) => a + (v - m) ** 3, 0) / n) / s ** 3
	return round(g1, 3)
}

function checkAssumptions(ctx) {
	const result = { sampleSize: null, missing: 0, varianceHomogeneity: null, skewness: null, notes: [] }
	if (ctx.type === 'two_group') {
		const { x, y } = ctx
		result.sampleSize = { group1: x.length, group2: y.length }
		result.missing = 0
		const lev = levene([x, y])
		result.varianceHomogeneity = lev
		if (lev.pValue < 0.05) {
			result.notes.push('Levene 检验提示方差不齐（p<0.05），已默认采用 Welch 校正 t 检验')
		}
		result.skewness = { group1: skewness(x), group2: skewness(y) }
		if (x.length < 30 || y.length < 30) {
			result.notes.push('样本量较小（每组 <30），若数据明显偏态，建议改用 Mann-Whitney U 非参数检验')
		}
	} else if (ctx.type === 'paired') {
		result.sampleSize = { pairs: ctx.d.length }
		result.skewness = skewness(ctx.d)
		if (ctx.d.length < 30) result.notes.push('配对样本量较小，若差值明显偏态，建议改用 Wilcoxon 符号秩检验')
	} else if (ctx.type === 'multi_group') {
		const { groups } = ctx
		result.sampleSize = { groups: groups.length, total: groups.reduce((s, g) => s + g.length, 0) }
		const lev = levene(groups)
		result.varianceHomogeneity = lev
		if (lev.pValue < 0.05) result.notes.push('Levene 检验提示方差不齐，建议采用 Welch ANOVA 或非参数 Kruskal-Wallis 检验（第二阶段）')
	}
	return result
}

/* ================= 客观解释（模板化，非 AI 编造） ================= */

function interpretP(p, what) {
	if (p === null || p === undefined || Number.isNaN(p)) return `${what}：无法计算 P 值。`
	const sig = p < 0.05
	return (
		`${what}，P=${p < 0.001 ? '<0.001' : p.toFixed(3)}。` +
		(sig
			? '在 α=0.05 显著性水平下拒绝原假设，差异具有统计学意义；但统计学显著不等同于临床意义，需结合效应量与专业判断。'
			: '在 α=0.05 显著性水平下不能拒绝原假设，尚不能认为存在差异/关联；不代表"无差异"，可能受样本量与检验效能限制。')
	)
}

function interpretCorr(r, p, name) {
	const abs = Math.abs(r)
	const strength =
		abs >= 0.8 ? '极强' : abs >= 0.6 ? '强' : abs >= 0.4 ? '中等' : abs >= 0.2 ? '弱' : '极弱'
	const direction = r > 0 ? '正' : r < 0 ? '负' : '无'
	return (
		`${name}：r=${round(r, 3)}（${strength}${direction}相关），P=${p < 0.001 ? '<0.001' : p.toFixed(3)}。` +
		'相关分析仅反映变量间共变关系，不能推断因果；若为观察性数据，需警惕混杂因素。'
	)
}

module.exports = {
	// 数学
	normalCDF,
	normalInv,
	tCDF,
	tQuantile,
	// 描述
	describe,
	// 检验
	tTestIndependent,
	tTestPaired,
	anova,
	chiSquare,
	fisherExact,
	mannWhitney,
	wilcoxonPaired,
	pearson,
	spearman,
	// 前提
	levene,
	skewness,
	checkAssumptions,
	// 工具
	toNumbers,
	mean,
	sd,
	round
}
