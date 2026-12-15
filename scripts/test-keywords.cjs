/* 本地验证 mr-common/keywords.js 关键词提取效果（只读 D 盘样本，不写入） */
const fs = require('fs')
const path = require('path')
const { extractKeywords } = require('../uniCloud-alipay/cloudfunctions/common/mr-common/keywords.js')

const sample = process.argv[2] || 'D:\\科研竞赛 李老师\\脓毒症预后_中文全文翻译.md'
if (!fs.existsSync(sample)) {
	console.error('样本不存在:', sample)
	process.exit(1)
}
const raw = fs.readFileSync(sample, 'utf8')

// 粗拆标题 / 摘要 / 正文（仅测试用）
const title = (raw.match(/^#\s+(.+)$/m) || [, ''])[1].trim()
const absMatch = raw.match(/##\s*摘要([\s\S]*?)(?:\n##|\n\*\*关键词)/)
const abstract = absMatch ? absMatch[1].trim() : ''
const body = raw

console.log('标题:', title)
console.log('摘要长度:', abstract.length, ' 正文长度:', body.length)
console.log('='.repeat(70))

const r = extractKeywords({ title, abstract, text: body, topN: 15 })
console.log('提取关键词（共', r.keywords.length, '个）：')
r.keywords.forEach((k, i) => {
	console.log(`${String(i + 1).padStart(2)}. ${k.word.padEnd(18)} score=${String(k.score).padStart(6)}  source=${k.source}`)
})

// 断言：原文显式关键词应被命中
const declared = ['离线强化学习', '脓毒症', '预后']
const words = r.words
const hit = declared.filter((d) => words.some((w) => w.includes(d) || d.includes(w)))
console.log('='.repeat(70))
console.log('原文显式关键词命中:', hit.join('、') || '无')
if (hit.length < 2) {
	console.error('FAIL: 显式关键词命中不足 2 个')
	process.exit(1)
}
console.log('PASS: 关键词提取模块工作正常')
