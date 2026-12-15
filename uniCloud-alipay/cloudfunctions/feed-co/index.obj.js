'use strict'

/**
 * feed-co 科研前沿 · 最新文献资讯云对象
 *
 * 职责：
 *  1. 管理用户的「关注主题」订阅（可一键从已上传论文关键词同步，也可手动增删）；
 *  2. 按时间窗口（近 7 / 30 天）从公开学术源抓取最新文献：
 *       - PubMed E-utilities（医学权威，esearch + efetch，零依赖）
 *       - arXiv API（AI / 医学交叉预印本，Atom XML，零依赖）
 *  3. 抓取结果按用户隔离入库（feed_items），支持筛选 / 已读 / 收藏 / 分页；
 *  4. 一键加入文献库（创建 source='feed' 的 literature 记录，不改动 parser 链路）；
 *  5. 按需单篇 AI 解读（复用 mr.ai.chat，自动使用该用户自己的 DeepSeek Key）；
 *  6. workerRun 供 feed-worker 定时云函数经内部令牌调用，实现无人值守每日抓取。
 *
 * 设计约束：
 *  - 全部方法经 mr.requireAuth 校验，身份只来自服务端 token，绝不信任前端 user_id；
 *  - 不修改任何既有云对象 / 公共模块 / 登录与 Key 隔离逻辑，本目录为纯新增。
 */

const https = require('https')
const { URL } = require('url')
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const MAX_SUBSCRIPTIONS = 30
const MAX_KEYWORDS_SYNC = 12
// 逐主题检索：每个主题在单个源独立取最新 N 条，避免 OR 合并 + 统一 retmax 时
// 高频主题（如 sepsis）把冷门主题（如 brain-inspired）挤出结果窗口（实测 13 词 OR 时冷门词 0/30）
const PER_TOPIC_LIMIT = 20 // PubMed 每个主题 esearch 最多取回条数
const ARXIV_PER_TOPIC_LIMIT = 15 // arXiv 每个主题最多取回条数
const EFETCH_CHUNK = 100 // PubMed efetch 每批 ID 数
const PUBMED_INTERVAL_MS = 350 // NCBI 无 Key 限流约 3 req/s，请求间隔
const ARXIV_INTERVAL_MS = 3000 // arXiv 官方建议请求间隔 ≥3s
const FETCH_TIMEOUT_MS = 20000

// 模块级轻量防重入锁（单实例内避免同一用户并发重复抓取；DB 去重兜底）
const fetchingUids = new Set()

/* =========================================================================
 * 一、外网 HTTP 与文本 / XML 解析（零第三方依赖）
 * ========================================================================= */

function httpGetText(urlStr, timeoutMs = FETCH_TIMEOUT_MS, redirects = 0) {
	return new Promise((resolve, reject) => {
		let u
		try {
			u = new URL(urlStr)
		} catch (e) {
			return reject(new Error('非法 URL'))
		}
		const req = https.request(
			{
				hostname: u.hostname,
				port: u.port || 443,
				path: u.pathname + u.search,
				method: 'GET',
				headers: {
					'User-Agent': 'MedResearch-AI/0.3.4 (research literature aggregator; contact: local)',
					Accept: 'application/json, application/xml, text/xml, */*'
				}
			},
			(res) => {
				if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 3) {
					res.resume()
					const next = new URL(res.headers.location, urlStr).toString()
					return resolve(httpGetText(next, timeoutMs, redirects + 1))
				}
				const chunks = []
				res.on('data', (c) => chunks.push(c))
				res.on('end', () => {
					const text = Buffer.concat(chunks).toString('utf8')
					if (res.statusCode === 200) return resolve(text)
					const err = new Error('数据源返回 HTTP ' + res.statusCode + '：' + text.slice(0, 160))
					err.statusCode = res.statusCode
					reject(err)
				})
			}
		)
		req.on('error', reject)
		req.setTimeout(timeoutMs, () => {
			req.destroy(new Error('数据源请求超时'))
		})
		req.end()
	})
}

/** 对 429 / 5xx / 网络抖动做指数退避重试（arXiv 限流较常见） */
async function httpGetRetry(urlStr, opts = {}) {
	const retries = opts.retries != null ? opts.retries : 3
	const baseDelay = opts.baseDelay != null ? opts.baseDelay : 2500
	let lastErr
	for (let attempt = 0; attempt <= retries; attempt++) {
		try {
			return await httpGetText(urlStr, opts.timeoutMs || FETCH_TIMEOUT_MS)
		} catch (e) {
			lastErr = e
			const msg = String(e && e.message ? e.message : e)
			const retryable = /HTTP 429|HTTP 5\d\d|超时|socket|network|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(msg)
			if (attempt >= retries || !retryable) throw e
			await mr.sleep(Math.round(baseDelay * Math.pow(1.8, attempt)))
		}
	}
	throw lastErr
}

function decodeEntities(s) {
	return String(s || '')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#x27;/g, "'")
		.replace(/&#39;/g, "'")
		.replace(/&nbsp;/g, ' ')
		.replace(/&#(\d+);/g, (m, n) => {
			try {
				return String.fromCodePoint(Number(n))
			} catch (e) {
				return m
			}
		})
		.replace(/&#x([0-9a-fA-F]+);/g, (m, h) => {
			try {
				return String.fromCodePoint(parseInt(h, 16))
			} catch (e) {
				return m
			}
		})
		.replace(/&amp;/g, '&')
}

/** 去掉 XML 标签、CDATA 并解码实体，压缩空白 */
function cleanText(s) {
	let t = String(s || '')
	t = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
	t = t.replace(/<[^>]+>/g, '')
	t = decodeEntities(t)
	return t.replace(/\s+/g, ' ').trim()
}

const MONTH_MAP = {
	jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
	may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
	september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
}

/** 解析 PubMed 日期块；只有年份时 at=0（不伪造具体日期，列表过滤时保留） */
function parsePubDate(dateBlock) {
	if (!dateBlock) return { at: 0, text: '', precision: 'none' }
	const y = (dateBlock.match(/<Year>(\d{4})<\/Year>/) || [])[1]
	const mRaw = (dateBlock.match(/<Month>([^<]+)<\/Month>/) || [])[1]
	const d = (dateBlock.match(/<Day>(\d{1,2})<\/Day>/) || [])[1]
	if (y) {
		if (!mRaw) return { at: 0, text: y, precision: 'year' }
		// PubMed 的 <Month> 可能是数字（12）或英文缩写（Dec），都要兼容
		let mi
		const mTrim = String(mRaw).trim()
		if (/^\d{1,2}$/.test(mTrim)) mi = parseInt(mTrim, 10)
		else mi = MONTH_MAP[mTrim.slice(0, 3).toLowerCase()] || 1
		mi = Math.max(1, Math.min(12, mi))
		const di = d ? parseInt(d, 10) : 1
		const at = Date.UTC(Number(y), mi - 1, di)
		const text = `${y}-${String(mi).padStart(2, '0')}-${String(di).padStart(2, '0')}`
		return { at, text, precision: d ? 'day' : 'month' }
	}
	const med = (dateBlock.match(/<MedlineDate>([\s\S]*?)<\/MedlineDate>/) || [])[1]
	const ym = med && med.match(/(\d{4})/)
	if (ym) return { at: 0, text: ym[1], precision: 'year' }
	return { at: 0, text: '', precision: 'none' }
}

/** 解析 PubMed efetch XML（零依赖正则，结构规整） */
function parsePubMedXml(xml) {
	const out = []
	const blocks = xml.match(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/g) || []
	for (const b of blocks) {
		const pmid = (b.match(/<PMID[^>]*>(\d+)<\/PMID>/) || [])[1] || ''
		if (!pmid) continue
		const title = cleanText((b.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/) || [])[1] || '')

		let journal = ''
		const jm = b.match(/<Journal>[\s\S]*?<Title>([\s\S]*?)<\/Title>/)
		if (jm) journal = cleanText(jm[1])

		// 日期：优先电子发表日期 ArticleDate（通常最准）；不完整时用期刊 PubDate 补全
		let dateInfo = { at: 0, text: '', precision: 'none' }
		const ad = b.match(/<ArticleDate[^>]*>([\s\S]*?)<\/ArticleDate>/)
		if (ad) dateInfo = parsePubDate(ad[1])
		if (!dateInfo.at) {
			const pd = b.match(/<PubDate>([\s\S]*?)<\/PubDate>/)
			if (pd) {
				const pdInfo = parsePubDate(pd[1])
				if (pdInfo.at) dateInfo = pdInfo
				else if (!dateInfo.text) dateInfo = pdInfo
			}
		}

		// 作者：<Author> 可能带属性（ValidYN/EqualContrib），且要避免误匹配 <AuthorList> 容器
		const authors = []
		const authorBlocks = b.match(/<Author(?:\s[^>]*)?>[\s\S]*?<\/Author>/g) || []
		for (const ab of authorBlocks) {
			const ln = (ab.match(/<LastName>([\s\S]*?)<\/LastName>/) || [])[1]
			const fn = (ab.match(/<ForeName>([\s\S]*?)<\/ForeName>/) || [])[1]
			const cn = (ab.match(/<CollectiveName>([\s\S]*?)<\/CollectiveName>/) || [])[1]
			if (ln || fn) authors.push(cleanText([fn, ln].filter(Boolean).join(' ')))
			else if (cn) authors.push(cleanText(cn))
		}

		const absParts = []
		const absBlocks = b.match(/<AbstractText[^>]*>[\s\S]*?<\/AbstractText>/g) || []
		for (const ab of absBlocks) {
			const label = (ab.match(/<AbstractText[^>]*Label="([^"]*)"[^>]*>/) || [])[1]
			const inner = ab.replace(/^<AbstractText[^>]*>/, '').replace(/<\/AbstractText>$/, '')
			const text = cleanText(inner)
			if (text) absParts.push(label ? `${label}: ${text}` : text)
		}
		const abstract = absParts.join(' ')

		// PubMed 作者关键词 / MeSH 关键词（纳入相关性匹配）
		const pmKeywords = []
		const kwBlocks = b.match(/<Keyword(?:\s[^>]*)?>[\s\S]*?<\/Keyword>/g) || []
		for (const kb of kwBlocks) {
			const t = cleanText(kb.replace(/^<Keyword(?:\s[^>]*)?>/, '').replace(/<\/Keyword>$/, ''))
			if (t) pmKeywords.push(t)
		}

		let doi = ''
		const doiM =
			b.match(/<ArticleId IdType="doi"[^>]*>([\s\S]*?)<\/ArticleId>/) ||
			b.match(/<ELocationID EIdType="doi"[^>]*>([\s\S]*?)<\/ELocationID>/)
		if (doiM) doi = cleanText(doiM[1])

		out.push({
			source: 'pubmed',
			external_id: pmid,
			title,
			authors,
			journal: journal || 'PubMed',
			published_at: dateInfo.at,
			published_date: dateInfo.text,
			date_precision: dateInfo.precision,
			doi,
			url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
			abstract,
			keywords: pmKeywords
		})
	}
	return out
}

/** 解析 arXiv Atom XML */
function parseArxivXml(xml) {
	const out = []
	const blocks = xml.match(/<entry>[\s\S]*?<\/entry>/g) || []
	for (const b of blocks) {
		const idRaw = cleanText((b.match(/<id>([\s\S]*?)<\/id>/) || [])[1] || '')
		const idM = idRaw.match(/abs\/([^v\s]+)(v\d+)?/)
		const externalId = idM ? idM[1] : idRaw
		if (!externalId) continue
		const title = cleanText((b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '')
		const summary = cleanText((b.match(/<summary>([\s\S]*?)<\/summary>/) || [])[1] || '')
		const published = cleanText((b.match(/<published>([\s\S]*?)<\/published>/) || [])[1] || '')
		let publishedAt = 0
		let publishedDate = ''
		const dt = new Date(published)
		if (!isNaN(dt.getTime())) {
			publishedAt = dt.getTime()
			publishedDate = published.slice(0, 10)
		}
		const authors = []
		const nameBlocks = b.match(/<author(?:\s[^>]*)?>[\s\S]*?<\/author>/g) || []
		for (const ab of nameBlocks) {
			const nm = (ab.match(/<name>([\s\S]*?)<\/name>/) || [])[1]
			if (nm) authors.push(cleanText(nm))
		}
		let doi = ''
		const doiM = b.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/)
		if (doiM) doi = cleanText(doiM[1])
		out.push({
			source: 'arxiv',
			external_id: externalId,
			title,
			authors,
			journal: 'arXiv 预印本',
			published_at: publishedAt,
			published_date: publishedDate,
			date_precision: 'day',
			doi,
			url: idRaw || `https://arxiv.org/abs/${externalId}`,
			abstract: summary,
			keywords: []
		})
	}
	return out
}

/* =========================================================================
 * 二、关注词翻译 / 检索式构造 / 相关性匹配
 * ========================================================================= */

// 常见中文医学科研词 -> 英文检索词（长词在前，先替换）
const ZH_MAP = [
	// 注意：更长 / 更具体的词必须排在前面，避免被短词先替换
	['离线强化学习', 'offline reinforcement learning'],
	['深度强化学习', 'deep reinforcement learning'],
	['强化学习', 'reinforcement learning'],
	['卷积神经网络', 'convolutional neural network'],
	['循环神经网络', 'recurrent neural network'],
	['长短期记忆网络', 'long short-term memory'],
	['长短期记忆', 'long short-term memory'],
	['门控循环单元', 'gated recurrent unit'],
	['神经网络', 'neural network'],
	['机器学习', 'machine learning'],
	['深度学习', 'deep learning'],
	['自然语言处理', 'natural language processing'],
	['大语言模型', 'large language model'],
	['人工智能', 'artificial intelligence'],
	['迁移学习', 'transfer learning'],
	['联邦学习', 'federated learning'],
	['注意力机制', 'attention mechanism'],
	['知识图谱', 'knowledge graph'],
	['特征工程', 'feature engineering'],
	['交叉验证', 'cross validation'],
	['可解释性', 'interpretability'],
	['随机森林', 'random forest'],
	['梯度提升树', 'gradient boosting tree'],
	['梯度提升', 'gradient boosting'],
	['极端梯度提升', 'xgboost'],
	['支持向量机', 'support vector machine'],
	['逻辑回归', 'logistic regression'],
	['决策树', 'decision tree'],
	['数据挖掘', 'data mining'],
	['医学影像', 'medical imaging'],
	['电子病历', 'electronic health record'],
	['重症监护室', 'intensive care unit'],
	['重症监护', 'intensive care'],
	['重症医学', 'critical care medicine'],
	['感染性休克', 'septic shock'],
	['脓毒症', 'sepsis'],
	['脓毒血症', 'sepsis'],
	['败血症', 'sepsis'],
	['器官衰竭', 'organ failure'],
	['机械通气', 'mechanical ventilation'],
	['预测模型', 'prediction model'],
	['临床预测模型', 'clinical prediction model'],
	['列线图', 'nomogram'],
	['危险因素', 'risk factor'],
	['独立危险因素', 'independent risk factor'],
	['队列研究', 'cohort study'],
	['病例对照研究', 'case control study'],
	['病例对照', 'case control'],
	['随机对照试验', 'randomized controlled trial'],
	['随机对照', 'randomized controlled'],
	['生存分析', 'survival analysis'],
	['统计分析', 'statistical analysis'],
	['受试者工作特征曲线', 'receiver operating characteristic curve'],
	['受试者工作特征', 'receiver operating characteristic'],
	['曲线下面积', 'area under curve'],
	['召回率', 'recall'],
	['精确率', 'precision'],
	['准确率', 'accuracy'],
	['灵敏度', 'sensitivity'],
	['特异度', 'specificity'],
	['脑启发式', 'brain-inspired'],
	['脑启发', 'brain-inspired'],
	['预后', 'prognosis'],
	['死亡率', 'mortality'],
	['病死率', 'mortality'],
	['死亡', 'mortality'],
	['血压', 'blood pressure'],
	['血氧饱和度', 'oxygen saturation'],
	['血氧', 'oxygen saturation'],
	['心率', 'heart rate'],
	['体温', 'body temperature'],
	['肌酐', 'creatinine'],
	['乳酸', 'lactate'],
	['血小板', 'platelet'],
	['白细胞', 'leukocyte'],
	['休克', 'shock'],
	['感染', 'infection'],
	['炎症', 'inflammation'],
	['评分', 'score'],
	['预测', 'prediction'],
	['风险', 'risk'],
	['模型', 'model'],
	['临床', 'clinical'],
	['患者', 'patient'],
	['队列', 'cohort'],
	['回顾性', 'retrospective'],
	['相关性', 'correlation'],
	['动态', 'dynamic'],
	['静态', 'static'],
	['重症', 'critical care'],
	['监护', 'monitoring'],
	['脑神经机制', 'neural mechanism'],
	['脑神经', 'brain nerve'],
	['书写障碍', 'dysgraphia'],
	['阅读障碍', 'dyslexia']
]

// 英文缩写整词扩展为完整检索词（仅收录实测全称召回明显更高、且 PubMed 自动映射不足的缩写；
// 如 gru / sofa / xgboost 等 PubMed 自身映射更好，保持原样不扩展）
const EN_ABBR_MAP = [
	['drl', 'deep reinforcement learning'],
	['lstm', 'long short-term memory']
]

/** 中文关注词自动翻译为英文检索词；纯英文缩写整词扩展；完全无法翻译时回退原词 */
function translateKeyword(raw) {
	const kw = String(raw || '').trim()
	if (!kw) return ''
	if (!/[\u4e00-\u9fa5]/.test(kw)) {
		const low = kw.toLowerCase()
		for (const [abbr, full] of EN_ABBR_MAP) {
			if (low === abbr) return full
		}
		return kw
	}
	let out = kw
	for (const [zh, en] of ZH_MAP) {
		if (out.includes(zh)) out = out.split(zh).join(' ' + en + ' ')
	}
	out = out.replace(/[\u4e00-\u9fa5]+/g, ' ').replace(/\s+/g, ' ').trim()
	return out || kw
}

function cleanQuery(q) {
	return String(q || '')
		.replace(/[^\w\s\-]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

/** 构造 PubMed 单个词的检索片段（多词用 AND 连接，避免加引号做精确短语匹配导致召回过低） */
function pubmedClause(query) {
	const q = cleanQuery(query)
	if (!q) return ''
	const words = q.split(/\s+/).filter(Boolean)
	return words.length <= 1 ? words[0] : words.join(' AND ')
}

/** 构造 arXiv 单个词的检索片段（多词逐词 AND） */
function arxivClause(query) {
	const q = cleanQuery(query)
	if (!q) return ''
	const words = q.split(/\s+/).filter(Boolean)
	if (words.length <= 1) return `all:${words[0]}`
	return words.map((w) => `all:${w}`).join(' AND ')
}

/** 归一化：小写、连字符/下划线转空格、压缩空白，便于短语匹配 */
function normText(s) {
	return String(s || '')
		.toLowerCase()
		.replace(/[-_–—]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
}

/**
 * 英文检索词是否在文本中命中：
 * 单词按词边界匹配；多词按 AND 语义（每个词都出现，不要求连续短语），
 * 与 PubMed / arXiv 实际检索式（多词 AND）保持一致，避免漏标。
 */
function matchQueryInHay(c, hay) {
	const words = normText(c).split(/\s+/).filter(Boolean)
	if (!words.length) return false
	return words.every((w) => {
		const re = new RegExp('(^|[^a-z0-9])' + mr.escapeRegExp(w) + '([^a-z0-9]|$)', 'i')
		return re.test(hay)
	})
}

/**
 * 对抓取结果标注命中的用户关注词（用原始词 + 英文检索词双重匹配）。
 * @param {Map} [viaMap] external_id -> Set<keyword>，记录“检索接口按该主题查询并返回了此条”，
 *   用于弥补 PubMed 自动词映射 / MeSH 命中但标题摘要字面未出现的漏标。
 */
function annotateMatches(items, subs, viaMap) {
	for (const it of items) {
		const hay = normText(
			`${it.title || ''} ${it.abstract || ''} ${(it.authors || []).join(' ')} ${it.journal || ''} ${(it.keywords || []).join(' ')}`
		)
		const hits = []
		const via = viaMap && viaMap.get(it.external_id)
		if (via) {
			for (const k of via) {
				if (k && !hits.includes(k)) hits.push(k)
			}
		}
		for (const s of subs) {
			const candidates = [s.keyword, s.query].filter(Boolean)
			let matched = false
			for (const c0 of candidates) {
				const c = normText(c0)
				if (!c) continue
				const hasCJK = /[\u4e00-\u9fa5]/.test(c)
				if (hasCJK) {
					if (hay.includes(c)) {
						matched = true
						break
					}
				} else if (matchQueryInHay(c, hay)) {
					matched = true
					break
				}
			}
			if (matched && !hits.includes(s.keyword)) hits.push(s.keyword)
		}
		it.matched_keywords = hits
	}
}

// 医学语境词：用于把跨领域的纯方法学文献排到后面（只排序，不删除）
const MEDICAL_CONTEXT = [
	'patient', 'patients', 'sepsis', 'septic', 'clinical', 'hospital', 'icu', 'intensive care',
	'disease', 'treatment', 'therapy', 'mortality', 'morbidity', 'diagnosis', 'medical', 'health',
	'cancer', 'tumor', 'tumour', 'cardiac', 'renal', 'kidney', 'liver', 'lung', 'respiratory',
	'infection', 'inflammatory', 'critical care', 'surgery', 'surgical', 'drug', 'pharmacokinetic',
	'trial', 'cohort', 'prognosis', 'survival', 'biomarker', 'hospitalization', 'acute', 'care'
]
/** 归一化文本中是否包含某个候选词（单词用词边界；多词按 AND 语义，不要求连续短语） */
function matchInText(c, text) {
	if (!c) return false
	const words = normText(c).split(/\s+/).filter(Boolean)
	if (!words.length) return false
	return words.every((w) => new RegExp('(^|[^a-z0-9])' + mr.escapeRegExp(w) + '([^a-z0-9]|$)', 'i').test(text))
}

/**
 * 相关性评分（只用于排序，不删除条目）：
 * 命中词位置主导——标题 +10 / PubMed 关键词 +6 / 仅摘要 +2（每个词取最高位置，封顶 20）；
 * 医学语境词仅作小权重辅助（每个 +0.5，封顶 3），用于把纯跨领域方法学文献压后。
 * 这样“主题就是该方向”的文献排在仅在摘要顺带提及的文献之前。
 */
function medicalScore(it, subs) {
	const title = normText(it.title || '')
	const kwText = normText((it.keywords || []).join(' '))
	const abs = normText(it.abstract || '')
	let locScore = 0
	for (const s of subs) {
		if (!(it.matched_keywords || []).includes(s.keyword)) continue
		const cands = [s.keyword, s.query].filter(Boolean).map(normText)
		let loc = 0 // 0 未命中 / 1 摘要 / 2 关键词 / 3 标题
		for (const c of cands) {
			if (matchInText(c, title)) {
				loc = Math.max(loc, 3)
				break
			}
			if (matchInText(c, kwText)) loc = Math.max(loc, 2)
			if (matchInText(c, abs)) loc = Math.max(loc, 1)
		}
		locScore += loc === 3 ? 10 : loc === 2 ? 6 : loc === 1 ? 2 : 0
	}
	locScore = Math.min(locScore, 20)
	let ctxHits = 0
	const ctx = title + ' ' + abs
	for (const w of MEDICAL_CONTEXT) {
		if (matchInText(w, ctx)) {
			ctxHits++
			if (ctxHits >= 6) break
		}
	}
	return locScore + Math.min(ctxHits, 6) * 0.5
}

/* =========================================================================
 * 三、远程抓取（PubMed / arXiv，合并 OR 查询，分批 + 限流 + 容错 + 重试）
 * ========================================================================= */

/** PubMed esearch：只取 ID 列表（逐主题调用，独立配额） */
async function esearchPubMedIds(term, days, retmax) {
	const esearchUrl =
		'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=' +
		(retmax || PER_TOPIC_LIMIT) +
		'&sort=date&datetype=pdat&reldate=' +
		Math.max(1, parseInt(days, 10) || 7) +
		'&term=' +
		encodeURIComponent(term)
	const esText = await httpGetRetry(esearchUrl, { retries: 3, baseDelay: 1500 })
	let es
	try {
		es = JSON.parse(esText)
	} catch (e) {
		throw new Error('PubMed 检索结果解析失败')
	}
	return (es.esearchresult && es.esearchresult.idlist) || []
}

/** PubMed efetch：按 ID 批量取详情并解析 */
async function efetchPubMedByIds(ids) {
	if (!ids || !ids.length) return []
	const efetchUrl =
		'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&id=' + ids.join(',')
	const xml = await httpGetRetry(efetchUrl, { retries: 3, baseDelay: 1500 })
	return parsePubMedXml(xml)
}

async function fetchArxivBatch(term, days, retmax) {
	const url =
		'https://export.arxiv.org/api/query?search_query=' +
		encodeURIComponent(term) +
		'&start=0&max_results=' +
		(retmax || ARXIV_PER_TOPIC_LIMIT) +
		'&sortBy=submittedDate&sortOrder=descending'
	const xml = await httpGetRetry(url, { retries: 2, baseDelay: 2000, timeoutMs: 12000 })
	const items = parseArxivXml(xml)
	// arXiv 未在服务端按日期过滤，本地按发表时间兜底
	const cutoff = Date.now() - Math.max(1, parseInt(days, 10) || 7) * 86400000
	return items.filter((it) => !it.published_at || it.published_at >= cutoff)
}

/**
 * 按单个源抓取并处理（批次容错 / 标注 / 去重 / 弱相关过滤 / 评分排序）。
 * 逐源调用、抓完即入库，避免某一源慢或超时导致其他源已抓数据丢失。
 * @param {Array} subs 全量订阅 [{keyword, query, source}]（标注时用全量，保证跨源命中正确）
 * @param {number} days 时间窗口
 * @param {string} source 'pubmed' | 'arxiv'
 * @returns {Promise<{items:Array, errors:Array}>}
 */
async function fetchSource(querySubs, annotateSubs, days, source) {
	const errors = []
	const all = []
	const sourceSubs = querySubs.filter((s) => s.source === 'all' || s.source === source)
	if (!sourceSubs.length) return { items: [], errors }

	// external_id -> 命中该条目的订阅词集合。逐主题检索时记录“该主题的检索式确实返回了此条”，
	// 弥补 PubMed 自动词映射 / MeSH 命中但标题摘要字面未出现导致的漏标。
	const viaMap = new Map()
	const markVia = (id, keyword) => {
		if (!id || !keyword) return
		if (!viaMap.has(id)) viaMap.set(id, new Set())
		viaMap.get(id).add(keyword)
	}

	if (source === 'pubmed') {
		// 逐主题 esearch：每个主题独立配额，避免 OR 合并 + 统一 retmax 时高频主题把冷门主题挤出窗口
		const idList = []
		for (const s of sourceSubs) {
			const term = pubmedClause(s.query)
			if (!term) continue
			try {
				const ids = await esearchPubMedIds(term, days, PER_TOPIC_LIMIT)
				for (const id of ids) {
					markVia(id, s.keyword)
					idList.push(id)
				}
			} catch (e) {
				errors.push('PubMed：' + (e.message || '抓取失败'))
			}
			await mr.sleep(PUBMED_INTERVAL_MS) // NCBI 无 Key 限流 3 req/s，礼貌间隔
		}
		// 全部主题的 ID 去重后，分批 efetch 取详情（efetch 支持批量，减少请求数）
		const uniqIds = Array.from(new Set(idList))
		for (let i = 0; i < uniqIds.length; i += EFETCH_CHUNK) {
			const chunk = uniqIds.slice(i, i + EFETCH_CHUNK)
			try {
				const rows = await efetchPubMedByIds(chunk)
				all.push(...rows)
			} catch (e) {
				errors.push('PubMed：' + (e.message || '详情抓取失败'))
			}
			await mr.sleep(PUBMED_INTERVAL_MS)
		}
	} else if (source === 'arxiv') {
		// arXiv 同样逐主题检索（官方建议请求间隔 ≥3s），避免 OR 合并时冷门主题被高频主题挤出
		for (const s of sourceSubs) {
			const term = arxivClause(s.query)
			if (!term) continue
			try {
				const rows = await fetchArxivBatch(term, days, ARXIV_PER_TOPIC_LIMIT)
				for (const r of rows) {
					markVia(r.external_id, s.keyword)
					all.push(r)
				}
			} catch (e) {
				errors.push('arXiv：' + (e.message || '抓取失败'))
			}
			await mr.sleep(ARXIV_INTERVAL_MS)
		}
	}

	// 标注命中词（用全量订阅词 + 检索归属）
	annotateMatches(all, annotateSubs, viaMap)

	// 源内去重（source + external_id）
	const map = new Map()
	for (const it of all) {
		const key = it.source + '::' + it.external_id
		if (!map.has(key)) map.set(key, it)
	}
	let items = Array.from(map.values())

	// 优先保留确实命中关注词的条目；若过滤后为空（匹配过严 / 源异常），退回全部结果兜底
	const matched = items.filter((it) => (it.matched_keywords || []).length > 0)
	if (matched.length) items = matched

	// 医学相关性排序（高分在前，同分按发表时间倒序）
	for (const it of items) it._medScore = medicalScore(it, annotateSubs)
	items.sort((a, b) => b._medScore - a._medScore || (b.published_at || 0) - (a.published_at || 0))

	return { items, errors }
}

/* =========================================================================
 * 四、按用户抓取并入库（feed-co.fetchNow 与 feed-worker 共用）
 * ========================================================================= */

async function runFetchForUser(db, uid, opts = {}) {
	const days = mr.clamp(parseInt(opts.days, 10) || 7, 1, 90)
	const sources = Array.isArray(opts.sources) && opts.sources.length ? opts.sources : ['pubmed', 'arxiv']
	const nowTs = mr.now()

	const subRes = await db
		.collection('feed_subscriptions')
		.where({ user_id: uid, enabled: true })
		.limit(MAX_SUBSCRIPTIONS)
		.get()
	const subscriptions = subRes.data || []
	const totalTopics = subscriptions.length
	if (!subscriptions.length) {
		return {
			skipped: 'no_subscription', fetched: 0, inserted: 0, updated: 0, days, sources, errors: [], zeroHit: [],
			done: true, nextOffset: 0, totalTopics: 0, processedTopics: 0
		}
	}

	// 自动翻译 / 修正旧主题的 query（中文补译、英文缩写扩展、旧的错误 query 回写）
	for (const s of subscriptions) {
		const translated = translateKeyword(s.keyword)
		if (translated && translated !== s.query) {
			try {
				await db.collection('feed_subscriptions').doc(s._id).update({ query: translated, updated_at: nowTs })
				s.query = translated // 同步内存，本次抓取即用新 query
			} catch (e) {}
		}
	}
	const allSubs = subscriptions.map((s) => ({
		keyword: s.keyword,
		query: s.query || translateKeyword(s.keyword),
		source: s.source || 'all'
	}))

	// 分块抓取：前端按 topicOffset / topicLimit 逐块调用，保证单次云函数调用在网关超时内完成；
	// feed-worker 不传 limit，一次处理全部主题。
	const offset = Math.max(0, parseInt(opts.topicOffset, 10) || 0)
	const limit = Math.max(0, parseInt(opts.topicLimit, 10) || 0)
	const chunkSubs = limit > 0 ? subscriptions.slice(offset, offset + limit) : subscriptions
	const done = limit <= 0 || offset + chunkSubs.length >= totalTopics
	const nextOffset = offset + chunkSubs.length
	const chunkQuerySubs = chunkSubs.map((s) => ({
		keyword: s.keyword,
		query: s.query || translateKeyword(s.keyword),
		source: s.source || 'all'
	}))

	// 一次性拉回该用户已有条目，内存建索引，避免逐条查询
	const existRes = await db.collection('feed_items').where({ user_id: uid }).limit(1000).get()
	const existMap = new Map()
	for (const doc of existRes.data || []) {
		existMap.set(doc.source + '::' + doc.external_id, doc)
	}

	let inserted = 0
	let updated = 0
	let fetched = 0
	const hitCount = {}
	const errors = []

	// 并发写库池：云函数内 DB 写是网络往返，并发 5 显著缩短总耗时；
	// 每条写入独立 try/catch，单条失败不影响其他条目，也绝不覆盖用户的已读 / 收藏 / 导入 / AI 解读字段。
	const WRITE_CONCURRENCY = 5
	async function runWritePool(tasks) {
		let cursor = 0
		const workers = Array.from({ length: Math.min(WRITE_CONCURRENCY, tasks.length) }, async () => {
			while (cursor < tasks.length) {
				const idx = cursor++
				await tasks[idx]()
			}
		})
		await Promise.all(workers)
	}

	// 逐源抓取并立即入库：某一源慢 / 限流 / 超时，不影响另一源已抓到的数据落库
	for (const source of sources) {
		let items = []
		try {
			// 抓取只用本块主题；标注 / 评分用全量主题，保证跨主题命中也能正确标注
			const r = await fetchSource(chunkQuerySubs, allSubs, days, source)
			items = r.items || []
			errors.push(...(r.errors || []))
		} catch (e) {
			errors.push((source === 'pubmed' ? 'PubMed' : 'arXiv') + '：' + (e.message || '抓取失败'))
			continue
		}
		fetched += items.length

		const writeTasks = []
		for (const it of items) {
			for (const k of it.matched_keywords || []) hitCount[k] = (hitCount[k] || 0) + 1
			const key = it.source + '::' + it.external_id
			const existing = existMap.get(key)
			const base = {
				title: it.title || '（无标题）',
				authors: it.authors || [],
				journal: it.journal || '',
				published_at: it.published_at || 0,
				published_date: it.published_date || '',
				date_precision: it.date_precision || 'none',
				doi: it.doi || '',
				url: it.url || '',
				abstract: it.abstract || '',
				matched_keywords: it.matched_keywords || [],
				relevance_score: Math.round((it._medScore || 0) * 10) / 10,
				window_days: days,
				fetched_at: nowTs,
				updated_at: nowTs
			}
			if (existing) {
				// 只更新元数据，绝不覆盖用户的已读 / 收藏 / 导入 / AI 解读
				writeTasks.push(async () => {
					try {
						await db.collection('feed_items').doc(existing._id).update(base)
						updated++
					} catch (e) {}
				})
			} else {
				const doc = {
					user_id: uid,
					source: it.source,
					external_id: it.external_id,
					...base,
					read: false,
					favorite: false,
					imported_literature_id: '',
					ai_interpretation: '',
					ai_interpreted_at: 0,
					created_at: nowTs
				}
				writeTasks.push(async () => {
					try {
						await db.collection('feed_items').add(doc)
						inserted++
					} catch (e) {}
				})
			}
		}
		await runWritePool(writeTasks)
	}

	// 只更新本块主题的 last_count（分块模式下不能把未处理主题的计数清零）
	for (const s of chunkSubs) {
		try {
			await db
				.collection('feed_subscriptions')
				.doc(s._id)
				.update({ last_fetch_at: nowTs, last_count: hitCount[s.keyword] || 0, updated_at: nowTs })
		} catch (e) {}
	}

	// 本块在时间窗内 0 命中的主题（前端跨块累加后统一提示）
	const zeroHit = chunkSubs
		.filter((s) => (hitCount[s.keyword] || 0) === 0)
		.map((s) => s.keyword)

	return {
		skipped: '',
		fetched,
		inserted,
		updated,
		days,
		sources,
		errors,
		zeroHit,
		fetchedAt: nowTs,
		done,
		nextOffset,
		totalTopics,
		processedTopics: chunkSubs.length
	}
}

/* =========================================================================
 * 五、云对象
 * ========================================================================= */

const self = {
	/** 订阅列表 */
	async getSubscriptions() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const res = await db
				.collection('feed_subscriptions')
				.where({ user_id: auth.uid })
				.orderBy('created_at', 'asc')
				.limit(MAX_SUBSCRIPTIONS)
				.get()
			return { list: res.data || [], total: (res.data || []).length }
		})
	},

	/** 新增关注词 */
	async addSubscription(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const keyword = String(params.keyword || '').trim().slice(0, 60)
			if (!keyword) throw new mr.BizError('请输入要关注的研究主题 / 关键词', 'MISSING_KEYWORD')
			const source = ['all', 'pubmed', 'arxiv'].includes(params.source) ? params.source : 'all'

			const existRes = await db
				.collection('feed_subscriptions')
				.where({ user_id: auth.uid })
				.limit(MAX_SUBSCRIPTIONS)
				.get()
			const list = existRes.data || []
			if (list.length >= MAX_SUBSCRIPTIONS) {
				throw new mr.BizError(`最多关注 ${MAX_SUBSCRIPTIONS} 个主题，请先删除部分主题`, 'SUBSCRIPTION_LIMIT')
			}
			const dup = list.find((s) => String(s.keyword).trim().toLowerCase() === keyword.toLowerCase())
			if (dup) throw new mr.BizError('该主题已在关注列表中', 'DUPLICATE_KEYWORD')

			const nowTs = mr.now()
			const doc = {
				user_id: auth.uid,
				keyword,
				query: translateKeyword(keyword),
				source,
				enabled: true,
				last_fetch_at: 0,
				last_count: 0,
				created_at: nowTs,
				updated_at: nowTs
			}
			const addRes = await db.collection('feed_subscriptions').add(doc)
			return { id: addRes.id || addRes._id, ...doc }
		})
	},

	/** 删除关注词 */
	async removeSubscription(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const id = String(params.id || '')
			if (!id) throw new mr.BizError('缺少订阅 ID', 'MISSING_ID')
			const res = await db.collection('feed_subscriptions').doc(id).get()
			const doc = res.data && res.data[0]
			mr.assertOwner(doc, auth.uid)
			await db.collection('feed_subscriptions').doc(id).remove()
			return { success: true }
		})
	},

	/** 启用 / 停用关注词 */
	async toggleSubscription(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const id = String(params.id || '')
			const enabled = params.enabled !== false
			const res = await db.collection('feed_subscriptions').doc(id).get()
			const doc = res.data && res.data[0]
			mr.assertOwner(doc, auth.uid)
			await db.collection('feed_subscriptions').doc(id).update({ enabled, updated_at: mr.now() })
			return { success: true, enabled }
		})
	},

	/** 一键从当前用户已解析文献的关键词聚合关注主题 */
	async syncFromLiterature() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const litRes = await db
				.collection('literature')
				.where({ user_id: auth.uid })
				.limit(100)
				.get()
			const freq = new Map()
			const STOP = new Set([
				'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'for', 'on', 'with',
				'等', '研究', '分析', '临床', '患者'
			])
			for (const lit of litRes.data || []) {
				const kws = Array.isArray(lit.keywords) ? lit.keywords : []
				for (const k0 of kws) {
					const k = String(k0 || '').trim()
					if (!k || k.length < 2 || k.length > 40) continue
					if (STOP.has(k.toLowerCase())) continue
					freq.set(k, (freq.get(k) || 0) + 1)
				}
			}
			const candidates = Array.from(freq.entries())
				.sort((a, b) => b[1] - a[1])
				.slice(0, MAX_KEYWORDS_SYNC)
				.map(([k]) => k)

			const subRes = await db.collection('feed_subscriptions').where({ user_id: auth.uid }).limit(MAX_SUBSCRIPTIONS).get()
			const existing = new Set((subRes.data || []).map((s) => String(s.keyword).trim().toLowerCase()))
			const nowTs = mr.now()
			let added = 0
			for (const keyword of candidates) {
				if (existing.has(keyword.toLowerCase())) continue
				await db.collection('feed_subscriptions').add({
					user_id: auth.uid,
					keyword,
					query: translateKeyword(keyword),
					source: 'all',
					enabled: true,
					last_fetch_at: 0,
					last_count: 0,
					created_at: nowTs,
					updated_at: nowTs
				})
				existing.add(keyword.toLowerCase())
				added++
			}
			return { added, candidates, total: candidates.length }
		})
	},

	/** 立即抓取（页面“立即更新” / 进入页面自动检查时调用） */
	async fetchNow(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			if (fetchingUids.has(uid)) throw new mr.BizError('正在抓取最新文献，请稍候…', 'FEED_FETCHING')
			fetchingUids.add(uid)
			try {
				const days = mr.clamp(parseInt(params.days, 10) || 7, 1, 90)
				let sources = Array.isArray(params.sources) ? params.sources : ['pubmed', 'arxiv']
				sources = sources.filter((s) => ['pubmed', 'arxiv'].includes(s))
				if (!sources.length) sources = ['pubmed', 'arxiv']
				const result = await runFetchForUser(db, uid, {
					days,
					sources,
					topicOffset: params.topicOffset,
					topicLimit: params.topicLimit
				})
				return result
			} finally {
				fetchingUids.delete(uid)
			}
		})
	},

	/** 资讯列表（筛选 / 分页 / 排序） */
	async listItems(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const { skip, limit, page, pageSize } = mr.paginate(params.page, params.pageSize)
			const where = { user_id: uid }

			const days = parseInt(params.days, 10)
			if (days && days > 0) {
				const cutoff = Date.now() - days * 86400000
				// 日期精确的按发表时间过滤；仅年份/无日期（published_at=0）的条目保留，避免误杀
				where.published_at = dbCmd.or([dbCmd.gte(cutoff), dbCmd.eq(0)])
			}
			if (params.source && params.source !== 'all') where.source = params.source
			if (params.keyword) where.matched_keywords = String(params.keyword)
			if (params.onlyUnread === true || params.onlyUnread === 'true') where.read = false
			if (params.favorite === true || params.favorite === 'true') where.favorite = true

			let query = db.collection('feed_items').where(where)
			let countQuery = db.collection('feed_items').where(where)

			const q = String(params.q || '').trim()
			if (q) {
				const reg = new db.RegExp({ regexp: mr.escapeRegExp(q), options: 'i' })
				const orCond = dbCmd.or([{ title: reg }, { authors: reg }, { abstract: reg }, { journal: reg }])
				query = query.where(orCond)
				countQuery = countQuery.where(orCond)
			}

			// 排序：relevance=相关优先（评分高在前，同分按发表时间）；latest=最新优先（默认时间倒序）
			const sortMode = params.sort === 'latest' ? 'latest' : 'relevance'
			const listQuery =
				sortMode === 'latest'
					? query.orderBy('published_at', 'desc').orderBy('fetched_at', 'desc')
					: query
							.orderBy('relevance_score', 'desc')
							.orderBy('published_at', 'desc')
							.orderBy('fetched_at', 'desc')

			const [listRes, countRes] = await Promise.all([
				listQuery.skip(skip).limit(limit).get(),
				countQuery.count()
			])
			return { list: listRes.data || [], total: countRes.total, page, pageSize, sort: sortMode }
		})
	},

	/** 标记已读 / 未读 */
	async markRead(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const id = String(params.id || '')
			const read = params.read !== false
			const res = await db.collection('feed_items').doc(id).get()
			const doc = res.data && res.data[0]
			mr.assertOwner(doc, auth.uid)
			await db.collection('feed_items').doc(id).update({ read, updated_at: mr.now() })
			return { success: true, read }
		})
	},

	/** 收藏 / 取消收藏 */
	async toggleFavorite(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const id = String(params.id || '')
			const favorite = params.favorite !== false
			const res = await db.collection('feed_items').doc(id).get()
			const doc = res.data && res.data[0]
			mr.assertOwner(doc, auth.uid)
			await db.collection('feed_items').doc(id).update({ favorite, updated_at: mr.now() })
			return { success: true, favorite }
		})
	},

	/** 一键加入文献库（创建 source='feed' 的 literature 记录，不触发 PDF 解析） */
	async importToLibrary(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const id = String(params.id || '')
			const res = await db.collection('feed_items').doc(id).get()
			const item = res.data && res.data[0]
			mr.assertOwner(item, uid)

			if (item.imported_literature_id) {
				return { literatureId: item.imported_literature_id, duplicated: true }
			}

			const year = item.published_date ? parseInt(String(item.published_date).slice(0, 4), 10) : 0
			const nowTs = mr.now()
			const litDoc = {
				user_id: uid,
				title: item.title || '未命名文献',
				authors: item.authors || [],
				journal: item.journal || '',
				year: year || null,
				doi: item.doi || '',
				abstract: item.abstract || '',
				keywords: item.matched_keywords || [],
				category: '科研前沿',
				tags: ['科研前沿', item.source === 'arxiv' ? 'arXiv预印本' : 'PubMed'],
				favorite: false,
				file_id: '',
				file_name: '',
				file_size: 0,
				file_hash: '',
				page_count: 0,
				parse_status: 'completed',
				parse_progress: 100,
				content_id: '',
				chunk_count: 0,
				source: 'feed',
				external_url: item.url || '',
				error_message: '',
				created_at: nowTs,
				updated_at: nowTs
			}
			const addRes = await db.collection('literature').add(litDoc)
			const literatureId = addRes.id || addRes._id
			await db
				.collection('feed_items')
				.doc(id)
				.update({ imported_literature_id: literatureId, updated_at: nowTs })
			return { literatureId, duplicated: false }
		})
	},

	/** 按需单篇 AI 解读（使用当前用户自己的 DeepSeek Key，结果持久化避免重复花费） */
	async aiInterpret(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const id = String(params.id || '')
			const force = params.force === true || params.force === 'true'
			const res = await db.collection('feed_items').doc(id).get()
			const item = res.data && res.data[0]
			mr.assertOwner(item, uid)

			if (!force && item.ai_interpretation) {
				return { content: item.ai_interpretation, cached: true, model: '' }
			}

			const userContent = [
				`【标题】${item.title || ''}`,
				`【作者】${(item.authors || []).join('、') || '未知'}`,
				`【期刊/来源】${item.journal || ''}`,
				`【发表日期】${item.published_date || '未知'}`,
				`【DOI】${item.doi || '无'}`,
				`【原文链接】${item.url || ''}`,
				`【命中的关注主题】${(item.matched_keywords || []).join('、') || '无'}`,
				`【摘要】${item.abstract || '（该来源未提供摘要）'}`
			].join('\n')

			const messages = [
				{
					role: 'system',
					content:
						'你是严谨的医学科研助手，正在帮助一位医学科研初学者追踪最新研究。' +
						'请仅依据用户提供的文献题录与摘要（来自 PubMed/arXiv 公开数据），用中文输出 Markdown，包含五部分：' +
						'1) 一句话核心结论；2) 研究问题与方法（摘要未说明的必须明确写“摘要未提及”，严禁编造）；' +
						'3) 主要发现/关键数据；4) 与该用户关注主题的相关性；5) 阅读建议与局限。' +
						'严格区分“摘要事实”与“AI 推测”，总长度控制在 600 字以内，不要输出与文献无关的内容。'
				},
				{ role: 'user', content: userContent }
			]

			const result = await mr.ai.chat({
				db,
				uid,
				messages,
				maxTokens: 1600,
				temperature: 0.3,
				useCache: false
			})
			const content = result.content || ''
			await db
				.collection('feed_items')
				.doc(id)
				.update({ ai_interpretation: content, ai_interpreted_at: mr.now(), updated_at: mr.now() })
			return { content, cached: false, model: result.model || '' }
		})
	},

	/** 顶部概览统计 */
	async getOverview() {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const uid = auth.uid
			const [subCnt, totalCnt, unreadCnt, favCnt, pubmedCnt, arxivCnt, lastRes] = await Promise.all([
				db.collection('feed_subscriptions').where({ user_id: uid, enabled: true }).count(),
				db.collection('feed_items').where({ user_id: uid }).count(),
				db.collection('feed_items').where({ user_id: uid, read: false }).count(),
				db.collection('feed_items').where({ user_id: uid, favorite: true }).count(),
				db.collection('feed_items').where({ user_id: uid, source: 'pubmed' }).count(),
				db.collection('feed_items').where({ user_id: uid, source: 'arxiv' }).count(),
				db
					.collection('feed_items')
					.where({ user_id: uid })
					.orderBy('fetched_at', 'desc')
					.limit(1)
					.get()
			])
			const last = lastRes.data && lastRes.data[0]
			return {
				subscriptionCount: subCnt.total,
				total: totalCnt.total,
				unread: unreadCnt.total,
				favorite: favCnt.total,
				pubmed: pubmedCnt.total,
				arxiv: arxivCnt.total,
				lastFetchAt: last ? last.fetched_at || 0 : 0
			}
		})
	},

	/**
	 * 定时 feed-worker 的公开入口（云函数间 importObject 调用）。
	 * 必须携带服务端内部令牌，前端无法获取。遍历所有启用订阅的用户逐一抓取。
	 */
	async workerRun(params = {}) {
		await mr.assertWorkerToken(db, params._workerToken)
		// 内部运维 / 手动补抓：指定 uid 时只抓该用户，可带 days 与 topicOffset/topicLimit 分块。
		// 仅持有服务端 worker_token 的调用方可使用，前端无法获取该令牌。
		if (params.uid) {
			const r = await runFetchForUser(db, String(params.uid), {
				days: params.days || 7,
				sources: ['pubmed', 'arxiv'],
				topicOffset: params.topicOffset || 0,
				topicLimit: params.topicLimit || 0
			})
			return { ok: true, targeted: true, uid: String(params.uid), ...r }
		}
		const subRes = await db
			.collection('feed_subscriptions')
			.where({ enabled: true })
			.limit(1000)
			.get()
		const userIds = Array.from(new Set((subRes.data || []).map((s) => s.user_id).filter(Boolean)))
		const results = []
		// 串行抓取受云函数超时约束（逐主题检索后单用户全源约 40–90s），单轮最多处理 5 个用户；
		// 超出的用户可在页面点“立即更新”（前端自动分块），或后续改为分批/异步队列。
		for (const uid of userIds.slice(0, 5)) {
			try {
				const r = await runFetchForUser(db, uid, { days: 7, sources: ['pubmed', 'arxiv'] })
				results.push({ uid, ok: true, ...r })
			} catch (e) {
				results.push({ uid, ok: false, error: e && e.message })
			}
			await mr.sleep(500)
		}
		return { ok: true, users: userIds.length, processed: results.length, results, at: mr.now() }
	}
}

module.exports = self
