/**
 * 轻量 Vue SFC 语法检查（不依赖 node_modules）。
 * 提取每个 .vue 的 <script setup>/<script> 内容，用 node --check 校验 ESM 语法；
 * 同时粗略校验 <template>/<script>/<style> 标签配对。
 *
 * 用法：node scripts/check-vue-syntax.mjs
 * 完整的模板编译校验请在 npm install 后运行：node scripts/check-sfc.mjs
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const DIRS = ['pages', 'components']

function walk(dir, acc = []) {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name)
		const st = statSync(p)
		if (st.isDirectory()) walk(p, acc)
		else if (name.endsWith('.vue')) acc.push(p)
	}
	return acc
}

const files = DIRS.flatMap((d) => {
	const p = join(ROOT, d)
	try {
		return walk(p)
	} catch {
		return []
	}
})

const tmp = mkdtempSync(join(tmpdir(), 'mr-vue-check-'))
let failed = 0
const errors = []

for (const file of files) {
	const src = readFileSync(file, 'utf8')
	const rel = relative(ROOT, file)

	// 1) 顶层块标签配对
	const openTpl = (src.match(/<template[\s>]/g) || []).length
	const closeTpl = (src.match(/<\/template>/g) || []).length
	if (openTpl !== closeTpl) {
		failed++
		errors.push(`[${rel}] <template> 标签不配对：open=${openTpl} close=${closeTpl}`)
	}
	const openScript = (src.match(/<script[\s>]/g) || []).length
	const closeScript = (src.match(/<\/script>/g) || []).length
	if (openScript !== closeScript) {
		failed++
		errors.push(`[${rel}] <script> 标签不配对：open=${openScript} close=${closeScript}`)
	}

	// 2) 提取脚本做 ESM 语法检查
	const blocks = [...src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])
	for (let i = 0; i < blocks.length; i++) {
		const code = blocks[i]
		if (!code.trim()) continue
		const tmpFile = join(tmp, `sfc_${files.indexOf(file)}_${i}.mjs`)
		writeFileSync(tmpFile, code, 'utf8')
		try {
			execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' })
		} catch (e) {
			failed++
			const msg = (e.stderr ? e.stderr.toString() : e.message).split('\n').slice(0, 6).join('\n')
			errors.push(`[${rel}] script#${i} 语法错误：\n${msg}`)
		}
	}
}

rmSync(tmp, { recursive: true, force: true })

console.log(`检查 .vue 文件 ${files.length} 个`)
if (errors.length) {
	console.error('\n发现问题：\n')
	errors.forEach((e) => console.error(e + '\n'))
	process.exit(1)
}
console.log('全部通过：script 语法与块标签配对正常。')
