/**
 * 完整 Vue SFC 编译检查（依赖 node_modules/@vue/compiler-sfc）。
 * 对 pages/ 与 components/ 下所有 .vue 执行 parse + compileScript + compileTemplate，
 * 捕获模板标签未闭合、指令/表达式语法错误、<script setup> 编译错误等。
 *
 * 用法：先 npm install，再 node scripts/check-sfc.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'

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
	try {
		return walk(join(ROOT, d))
	} catch {
		return []
	}
})

let failed = 0
const problems = []

for (const file of files) {
	const rel = relative(ROOT, file)
	const source = readFileSync(file, 'utf8')
	const id = 'mr' + Buffer.from(rel).toString('hex').slice(0, 12)

	const { descriptor, errors } = parse(source, { filename: file })
	if (errors && errors.length) {
		failed++
		problems.push(`[${rel}] parse 错误：\n` + errors.map((e) => '  - ' + e.message).join('\n'))
		continue
	}

	let bindings = {}
	try {
		const script = compileScript(descriptor, { id })
		bindings = script.bindings || {}
	} catch (e) {
		failed++
		problems.push(`[${rel}] <script setup> 编译失败：\n  - ${e.message}`)
		continue
	}

	if (descriptor.template) {
		const result = compileTemplate({
			source: descriptor.template.content,
			filename: file,
			id,
			compilerOptions: { bindingMetadata: bindings }
		})
		if (result.errors && result.errors.length) {
			failed++
			problems.push(
				`[${rel}] 模板编译错误：\n` +
					result.errors
						.map((e) => '  - ' + (e.message || String(e)))
						.join('\n')
			)
		}
	}
}

console.log(`完整编译检查 .vue 文件 ${files.length} 个`)
if (problems.length) {
	console.error('\n发现编译问题：\n')
	problems.forEach((p) => console.error(p + '\n'))
	process.exit(1)
}
console.log('全部通过：所有 SFC 的 script 与 template 均编译成功。')
