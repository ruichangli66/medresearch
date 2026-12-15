'use strict'

/**
 * 医学文献关键词规则提取（零依赖，云函数 / 本地 Node 均可运行）。
 *
 * 目标：没有配置 DeepSeek Key 时也能从标题、摘要、正文提取有意义的关键词；
 *       配置了 AI 时，AI 提取的关键词与规则结果合并去重。
 *
 * 候选来源（可信度梯队）：
 *   第一梯队 declared：论文显式“关键词 / Key words”行（最准，兼容 **关键词**： 等 markdown）
 *   第一梯队 ai：大模型结构化提取的关键词
 *   第二梯队 term：内置医学 / 统计 / AI / 中医术语词典命中（中英文多词短语）
 *   第三梯队 enword：英文高频实词（去停用词、轻量词形归一）
 *   第三梯队 zhgram：中文 3~4 字 n-gram（先把已知术语挖空再切，避免“毒症预”这类跨词碎片）
 *
 * 评分：标题×3 + 摘要×2 + 正文×1 的加权频次，叠加词典 / AI / 显式关键词加成。
 * 选择：按梯队顺序贪心锁定，统一做“包含关系去重”（保留更长、更具体的词），最后按分排序取 topN。
 */

// ---------------- 内置术语词典（医学 / 统计 / AI / 中医 / 文献计量，可按需扩充） ----------------
const MEDICAL_TERMS_ZH = [
	// 脓毒症 / 重症 / 感染
	'脓毒症', '脓毒性休克', '感染性休克', '败血症', '感染', '炎症', '炎症反应', '肺炎', '休克',
	'器官衰竭', '多器官衰竭', '多器官功能障碍', '器官功能障碍', '肾功能衰竭', '急性肾损伤',
	'呼吸衰竭', '心力衰竭', '肝功能衰竭', '重症肺炎', '急性呼吸窘迫综合征', '重症监护', '重症监护病房',
	'重症医学', '重症', '危重', '急救', '急诊', '急诊科', '麻醉', '手术', '机械通气', '气管插管',
	'血液净化', '血液透析', '连续性肾脏替代治疗', '体外膜肺氧合', '液体复苏', '血管活性药物',
	'去甲肾上腺素', '多巴胺', '肾上腺素', '多巴酚丁胺', '抗生素', '抗感染', '抗病毒', '激素',
	'免疫抑制剂', '营养支持', '肠内营养', '肠外营养', '输血', '血浆', '红细胞', '白细胞',
	'中性粒细胞', '淋巴细胞', '血小板', '血氧饱和度', '血气分析', '电解质', '血糖', '血红蛋白',
	'肌酐', '尿素氮', '胆红素', '白蛋白', '凝血功能', '乳酸', '降钙素原', '反应蛋白',
	'心率', '血压', '体温', '呼吸频率', '尿量', '意识', '昏迷', '谵妄', '镇静', '镇痛',
	// 结局 / 预后 / 流行病学
	'死亡率', '病死率', '死亡', '预后', '结局', '存活', '康复', '复发', '并发症', '危险因素',
	'保护因素', '预后因素', '预测因素', '独立危险因素', '发病率', '患病率', '流行病学',
	'早期预警', '风险评估', '风险预测', '风险评分', '临床干预', '生命体征', '临床决策',
	'早期预警评分', '健康管理', '疾病预防', '预防', '筛查', '随访', '复查',
	'护理', '治疗', '诊断', '鉴别诊断', '用药', '剂量', '疗效', '药物',
	'卫生', '健康', '公共卫生', '心理',
	// 慢病 / 中医
	'高血压', '糖尿病', '肿瘤', '癌症', '脑卒中', '中风', '心肌梗死', '冠心病', '心律失常',
	'中医', '中药', '针灸', '推拿', '拔罐', '艾灸', '辨证论治', '经络', '穴位', '气血', '阴阳',
	'脏腑', '湿热', '血瘀', '气虚', '阴虚', '阳虚', '方剂', '汤剂', '中成药', '中西医结合',
	// 研究设计 / 循证
	'循证医学', '随机对照试验', '随机对照', '队列研究', '病例对照研究', '横断面研究',
	'回顾性研究', '前瞻性研究', '观察性研究', '病例报告', '病例系列', '真实世界研究',
	'荟萃分析', '系统评价', '网状荟萃分析', '敏感性分析', '亚组分析', '文献计量', '知识图谱',
	'研究热点', '发展趋势', '关键词', '共现分析', '聚类分析', '可视化', '科学知识图谱',
	'纳入标准', '排除标准', '样本量', '伦理', '知情同意', '偏倚', '混杂因素', '选择偏倚',
	'信息偏倚', '发表偏倚',
	// 统计方法
	'相关性分析', '回归分析', '逻辑回归', '线性回归', '比例风险回归', '生存分析',
	'生存曲线', '风险比', '比值比', '相对危险度', '置信区间', '统计学意义', '统计学差异',
	'正态分布', '偏态分布', '方差齐性', '正态性检验', '卡方检验', '费希尔精确检验',
	't检验', '方差分析', '秩和检验', '非参数检验', '曼惠特尼检验', '威尔科克森检验',
	'克鲁斯卡尔沃利斯检验', '皮尔逊相关', '斯皮尔曼相关', '线性相关', '秩相关',
	'受试者工作特征', '曲线下面积', '约登指数', '最佳截断值', '灵敏度', '特异度',
	'阳性预测值', '阴性预测值', '准确率', '精确率', '召回率', '混淆矩阵', '列线图',
	'校准曲线', '决策曲线分析', '校准度', '区分度', '临床实用性', '数据质量', '缺失值',
	'异常值', '中位数', '四分位数', '均数', '标准差', '方差', '相关系数',
	// 机器学习 / AI
	'机器学习', '深度学习', '强化学习', '离线强化学习', '深度强化学习', '监督学习',
	'无监督学习', '神经网络', '卷积神经网络', '循环神经网络', '长短期记忆', '注意力机制',
	'随机森林', '决策树', '支持向量机', '朴素贝叶斯', '近邻算法', '梯度提升树',
	'集成学习', '交叉验证', '训练集', '测试集', '验证集', '过拟合', '欠拟合', '正则化',
	'特征工程', '特征选择', '特征重要性', '数据预处理', '缺失值插补', '标准化', '归一化',
	'不平衡数据', '数据增强', '模型评估', '模型解释', '可解释人工智能', '外部验证',
	'内部验证', '自助法', '人工智能', '大数据', '数据挖掘', '自然语言处理', '文本挖掘',
	'医学影像', '影像组学', '预测模型', '临床预测模型', '动态—静态神经网络', '动态静态神经网络',
	'脑启发', '随机策略', '奖励函数', '马尔可夫决策过程', '离线学习', '智能体',
	'电子病历', '临床数据', '数据库', '数据集', '数据集中',
	// 评分系统
	'序贯器官衰竭评分', '急性生理与慢性健康评分', '快速序贯器官衰竭评分', '格拉斯哥昏迷评分',
	'美国国立卫生研究院卒中量表'
]

const MEDICAL_TERMS_EN = [
	'sepsis', 'septic shock', 'infectious shock', 'mortality', 'prognosis', 'outcome',
	'risk prediction', 'risk assessment', 'risk score', 'early warning', 'intensive care',
	'critical care', 'organ failure', 'multiple organ dysfunction', 'mods', 'ards',
	'sofa', 'apache', 'qsofa', 'gcs', 'nihss', 'news', 'mews', 'mimic-iii', 'mimic', 'eicu',
	'lactate', 'procalcitonin', 'c-reactive protein', 'crp', 'wbc', 'platelet', 'hemoglobin',
	'creatinine', 'bilirubin', 'albumin', 'coagulation', 'blood gas', 'oxygen saturation',
	'heart rate', 'blood pressure', 'body temperature', 'respiratory rate', 'urine output',
	'mechanical ventilation', 'endotracheal intubation', 'vasopressor', 'norepinephrine',
	'dopamine', 'epinephrine', 'dobutamine', 'antibiotic', 'antiviral', 'steroid',
	'immunotherapy', 'fluid resuscitation', 'renal replacement therapy', 'crrt', 'hemodialysis',
	'ecmo', 'enteral nutrition', 'parenteral nutrition', 'blood transfusion',
	'reinforcement learning', 'offline reinforcement learning', 'deep reinforcement learning',
	'machine learning', 'deep learning', 'supervised learning', 'unsupervised learning',
	'neural network', 'convolutional neural network', 'recurrent neural network', 'lstm', 'gru',
	'transformer', 'attention mechanism', 'random forest', 'decision tree', 'support vector machine',
	'logistic regression', 'naive bayes', 'k-nearest neighbors', 'xgboost', 'lightgbm',
	'catboost', 'ensemble learning', 'cross-validation', 'training set', 'test set',
	'validation set', 'overfitting', 'underfitting', 'regularization', 'feature engineering',
	'feature selection', 'feature importance', 'data preprocessing', 'imputation',
	'standardization', 'normalization', 'imbalanced data', 'data augmentation',
	'model evaluation', 'model interpretation', 'explainable ai', 'shap', 'lime',
	'external validation', 'internal validation', 'bootstrap', 'nomogram', 'calibration',
	'decision curve', 'clinical utility', 'discrimination', 'calibration curve',
	'cox proportional hazards', 'hazard ratio', 'odds ratio', 'relative risk',
	'kaplan-meier', 'survival analysis', 'survival curve', 'roc', 'auc',
	'area under the curve', 'youden index', 'cutoff value', 'sensitivity', 'specificity',
	'positive predictive value', 'negative predictive value', 'accuracy', 'precision',
	'recall', 'f1-score', 'confusion matrix', 'confidence interval', 'p-value',
	'chi-square', "fisher's exact", 't-test', 'anova', 'mann-whitney', 'wilcoxon',
	'kruskal-wallis', 'pearson correlation', 'spearman correlation', 'rank correlation',
	'normal distribution', 'skewness', 'kurtosis', 'homogeneity of variance',
	'normality test', 'median', 'quartile', 'mean', 'standard deviation', 'variance',
	'meta-analysis', 'systematic review', 'network meta-analysis', 'randomized controlled trial',
	'cohort study', 'case-control', 'cross-sectional', 'retrospective study',
	'prospective study', 'observational study', 'case report', 'real-world evidence',
	'electronic health record', 'ehr', 'clinical decision support', 'vital signs',
	'inflammatory', 'inflammation', 'pneumonia', 'shock', 'renal failure', 'acute kidney injury',
	'respiratory failure', 'heart failure', 'emergency department', 'anesthesia', 'surgery',
	'evidence-based medicine', 'statistical significance', 'sample size', 'missing data',
	'outlier', 'brain-inspired', 'stochastic policy', 'markov decision process',
	'reward function', 'policy evaluation', 'agent', 'natural language processing',
	'text mining', 'medical imaging', 'radiomics', 'bibliometric', 'knowledge graph',
	'research hotspot', 'trend analysis', 'keyword co-occurrence', 'cluster analysis'
]

// ---------------- 停用词（仅用于过滤统计候选，不影响词典命中） ----------------
const STOP_EN = new Set(
	('the a an and or but if then than that this these those it its of to in on at by for with from as is are was were be been being have has had do does did will would can could should may might must shall not no nor so such both each few more most other some any all per via vs versus among between within without into over under about above below up down out off again further once here there when where why how what which who whom whose because while although though however therefore thus moreover furthermore additionally also only just very much many using used use based study studies paper article results conclusion methods method data analysis patients patient group groups level levels value values number numbers time times case cases total significant significantly difference differences compared compare comparison showed show shown found find suggest suggested indicate indicated report reported reporting according respectively etc eg ie et al fig figure table doi http https www com org net pdf vol pp ed eds edition press university department hospital china chinese code codes coding').split(' ')
)

// 中文虚词 + 无主题区分度的学术套话（仅过滤 n-gram；具体医学词一律不放入，交由词典/词频处理）
const STOP_ZH = new Set(
	('的 了 和 与 及 或 在 是 为 对 等 中 其 该 这 那 我 你 他 她 它 们 之 于 由 从 到 被 把 将 以 可 能 会 要 不 也 都 就 还 又 而 但 并 且 者 个 项 种 类 次 名 例 天 年 月 日 时 分 秒 上 下 左 右 前 后 内 外 间 多 少 大 小 高 低 好 坏 新 旧 长 短 早 晚 快 慢 我们 他们 它们 可以 可能 需要 应该 进行 通过 采用 具有 存在 以及 其中 本文 本研究 研究 方法 结果 结论 目的 背景 对象 资料 不同 相关 关系 影响 作用 效果 显著 统计学 意义 分析 比较 观察 探讨 评价 评估 应用 利用 结合 根据 按照 目前 近年来 随着 表明 提示 认为 发现 显示 报道 文献 综述 临床 医学 水平 情况 问题 方面 过程 方式 系统 结构 功能 机制 因素 原因 数据 信息 技术 模型 算法 指标 质量 标准 规范 流程 体系 模式 平台 软件 知识 论文 报告 设计 讨论 摘要 引言 创新 局限 展望 建议 理论 实践 经验 证据 循证 方法学 数据集 数据库 记录 样本 试验 实验 测量 观察 研究 分析 比较 评估 评价 应用 利用 采用 通过 进行 具有 存在 以及 其中 本文 本研究 目前 近年来 随着 表明 提示 认为 发现 显示 报道 文献 综述 临床 医学 水平 情况 问题 方面 过程 方式 系统 结构 功能 机制 因素 原因 数据 信息 技术 模型 算法 指标 质量 标准 规范 流程 体系 模式 平台 软件 知识 论文 报告 设计 讨论 摘要 引言 创新 局限 展望 建议 理论 实践 经验 证据 循证').split(/\s+/)
)

const ZH_CHAR = /[\u4e00-\u9fa5]/
const EN_WORD_RE = /[A-Za-z][A-Za-z0-9\-]{2,}/g
const ZH_SEG_RE = /[\u4e00-\u9fa5]{2,}/g
const ZH_STOP_CHARS = '的了和与及或在是为对等中其该这那之于由从到被把将以可会要不也都就还又而但并且者个项种类次名例'
// 泛化角色/场景语素：出现在中文 n-gram 中即过滤（如“临床医生”“脓毒症患者”）
const STOP_ZH_SUBSTR = ['医生', '患者', '病人', '护士', '医院', '病房', '科室', '门诊', '住院', '出院', '入院']

function normKey(w) {
	return String(w || '').toLowerCase().replace(/[\s\-_—–]+/g, '').trim()
}

/** 轻量英文词形归一（仅用于合并单复数 / 时态，展示仍用原词） */
function stemEn(w) {
	let x = w.toLowerCase()
	if (x.length > 4 && x.endsWith('ies')) x = x.slice(0, -3) + 'y'
	else if (x.length > 4 && x.endsWith('ses')) x = x.slice(0, -2)
	else if (x.length > 3 && x.endsWith('s') && !x.endsWith('ss')) x = x.slice(0, -1)
	else if (x.length > 4 && x.endsWith('ing')) x = x.slice(0, -3)
	else if (x.length > 3 && x.endsWith('ed')) x = x.slice(0, -2)
	return x
}

/** 抽取论文中显式标注的“关键词 / Key words”行（兼容 **关键词**： 等 markdown 符号） */
function extractDeclared(text) {
	const out = []
	if (!text) return out
	const patterns = [
		/关键词[\s*#]*[:：]\s*([^\n\r。；;]{2,240})/,
		/[Kk]ey\s*words?[\s*#]*[:：]\s*([^\n\r。；;]{2,240})/
	]
	for (const re of patterns) {
		const m = String(text).match(re)
		if (m && m[1]) {
			m[1].split(/[；;，,、\/\n\r\t]+/).forEach((raw) => {
				const w = raw.replace(/^[\s\*#\-\d.、]+|[\s\*#]+$/g, '').trim()
				if (w.length >= 2 && w.length <= 30 && !/^[\d\s]+$/.test(w)) out.push(w)
			})
		}
	}
	return out
}

/**
 * 主入口
 * @param {object} opts
 * @param {string} [opts.title]
 * @param {string} [opts.abstract]
 * @param {string} [opts.text] 正文（内部取前 20000 字符）
 * @param {string[]} [opts.aiKeywords] AI 已提取关键词
 * @param {number} [opts.topN=12]
 * @returns {{keywords:Array<{word:string,score:number,source:string}>, words:string[]}}
 */
function extractKeywords(opts = {}) {
	const title = String(opts.title || '')
	const abstract = String(opts.abstract || '')
	const body = String(opts.text || '').slice(0, 20000)
	const aiKeywords = Array.isArray(opts.aiKeywords) ? opts.aiKeywords.filter(Boolean) : []
	const topN = opts.topN || 12

	// key -> { word, score, sources:Set }
	const cand = new Map()
	function add(word, weight, source) {
		const w = String(word || '').trim()
		if (!w || w.length < 2 || w.length > 40) return
		const key = normKey(w)
		if (!key) return
		if (!cand.has(key)) cand.set(key, { word: w, score: 0, sources: new Set() })
		const c = cand.get(key)
		c.score += weight
		c.sources.add(source)
		if (w.length > c.word.length) c.word = w
	}

	const segments = [
		{ text: title, weight: 3 },
		{ text: abstract, weight: 2 },
		{ text: body, weight: 1 }
	]

	// 1) 显式关键词行（全文查找，通常位于摘要之后）
	const declaredWords = extractDeclared(title + '\n' + abstract + '\n' + body)
	declaredWords.forEach((w) => add(w, 8, 'declared'))

	// 2) AI 关键词（高权重，保证入选）
	aiKeywords.forEach((w) => add(w, 10, 'ai'))

	// 3) 内置术语词典命中（中英文多词短语，按段加权计数，单术语最多计 5 次）
	segments.forEach((seg) => {
		const t = seg.text || ''
		if (!t) return
		MEDICAL_TERMS_ZH.forEach((term) => {
			let count = 0
			let from = 0
			while (count < 5) {
				const i = t.indexOf(term, from)
				if (i === -1) break
				count++
				from = i + term.length
			}
			if (count) add(term, seg.weight * count + 4, 'term')
		})
		const lower = t.toLowerCase()
		MEDICAL_TERMS_EN.forEach((term) => {
			let count = 0
			let from = 0
			while (count < 5) {
				const i = lower.indexOf(term, from)
				if (i === -1) break
				count++
				from = i + term.length
			}
			if (count) add(term, seg.weight * count + 4, 'term')
		})
	})

	// 4) 英文高频实词
	segments.forEach((seg) => {
		const t = seg.text || ''
		if (!t) return
		const freq = new Map()
		;(t.match(EN_WORD_RE) || []).forEach((raw) => {
			const w = raw.toLowerCase()
			if (w.length < 3 || STOP_EN.has(w) || /^\d+$/.test(w)) return
			if (STOP_EN.has(stemEn(w))) return
			freq.set(w, (freq.get(w) || 0) + 1)
		})
		freq.forEach((count, w) => {
			if (seg.weight === 1 && count < 2) return // 正文需 ≥2 次
			add(w, seg.weight * count, 'enword')
		})
	})

	// 5) 中文 n-gram：先把已知术语 / 显式词 / AI 词挖空，再切 3~4 字，避免跨词碎片
	const maskTerms = [...new Set([...MEDICAL_TERMS_ZH, ...STOP_ZH_SUBSTR, ...declaredWords, ...aiKeywords])]
		.filter((w) => /[\u4e00-\u9fa5]/.test(w))
		.sort((a, b) => b.length - a.length)
	segments.forEach((seg) => {
		let t = seg.text || ''
		if (!t) return
		for (const term of maskTerms) {
			if (t.includes(term)) t = t.split(term).join(' '.repeat(term.length))
		}
		const freq = new Map()
		;(t.match(ZH_SEG_RE) || []).forEach((segText) => {
			const maxN = Math.min(4, segText.length)
			for (let n = 3; n <= maxN; n++) {
				for (let i = 0; i + n <= segText.length; i++) {
					const gram = segText.slice(i, i + n)
					if (!ZH_CHAR.test(gram[0]) || !ZH_CHAR.test(gram[n - 1])) continue
					if (STOP_ZH.has(gram)) continue
					if (STOP_ZH_SUBSTR.some((s) => gram.includes(s))) continue
					let bad = false
					for (const ch of gram) {
						if (ZH_STOP_CHARS.includes(ch)) {
							bad = true
							break
						}
					}
					if (bad || /^(.)\1+$/.test(gram)) continue
					freq.set(gram, (freq.get(gram) || 0) + 1)
				}
			}
		})
		freq.forEach((count, gram) => {
			// 标题/摘要出现即保留；正文需 ≥4 次
			if (seg.weight === 1 && count < 4) return
			add(gram, seg.weight * count, 'zhgram')
		})
	})

	// 6) 分梯队选择 + 包含关系去重
	const all = [...cand.values()].map((c) => ({
		word: c.word,
		score: Math.round(c.score * 10) / 10,
		source: [...c.sources].join('+'),
		tier: c.sources.has('declared') || c.sources.has('ai') ? 1 : c.sources.has('term') ? 2 : 3
	}))
	const tier1 = all.filter((x) => x.tier === 1).sort((a, b) => b.score - a.score)
	const tier2 = all.filter((x) => x.tier === 2).sort((a, b) => b.score - a.score)
	const tier3 = all.filter((x) => x.tier === 3).sort((a, b) => b.score - a.score)

	const picked = []
	function tryAdd(item) {
		const k = normKey(item.word)
		for (let i = 0; i < picked.length; i++) {
			const p = picked[i]
			const pk = normKey(p.word)
			if (k === pk) return
			if (pk.includes(k)) return // 当前词是已选词的子串（已选更具体/更高分），跳过
			if (k.includes(pk)) {
				// 当前词包含已选词：更长且分数不低于 0.8 倍时替换为更具体的词
				if (item.score >= p.score * 0.8) {
					picked[i] = item
					return
				}
				return
			}
		}
		picked.push(item)
	}
	tier1.forEach(tryAdd)
	tier2.forEach(tryAdd)
	tier3.forEach(tryAdd)

	const finalList = picked.sort((a, b) => b.score - a.score).slice(0, topN)
	return {
		keywords: finalList,
		words: finalList.map((x) => x.word)
	}
}

module.exports = {
	extractKeywords,
	extractDeclared,
	MEDICAL_TERMS_ZH,
	MEDICAL_TERMS_EN
}
