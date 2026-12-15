/**
 * 运行时引用完整性检查（不依赖构建）：
 *  A. 解析所有 .vue/.js 中的 import / 动态 import 说明符，校验 @/ 与相对路径真实存在；
 *  B. 校验模板中使用的 <mr-xxx> 自动组件都有对应 components/mr-xxx/mr-xxx.vue。
 *  裸包名：node_modules 存在即通过；@dcloudio/* 等 HBuilderX 内置包跳过。
 *
 * 用法：node scripts/check-imports.mjs
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname, resolve, relative, sep } from 'node:path'

const ROOT = process.cwd()
const SRC_DIRS = ['pages', 'components', 'api', 'utils', 'store']
const ENTRY_FILES = ['main.js', 'App.vue']

function walk(dir, acc = []) {
	let names = []
	try {
		names = readdirSync(dir)
	} catch {
		return acc
	}
	for (const name of names) {
		const p = join(dir, name)
		const st = statSync(p)
		if (st.isDirectory()) {
			if (name === 'node_modules' || name === '.git' || name === '.venv') continue
			walk(p, acc)
		} else if (/\.(vue|js|mjs|ts)$/.test(name)) acc.push(p)
	}
	return acc
}

const files = [
	...SRC_DIRS.flatMap((d) => walk(join(ROOT, d))),
	...ENTRY_FILES.map((f) => join(ROOT, f)).filter((f) => existsSync(f))
]

const BUILTIN_PREFIXES = ['@dcloudio/', 'vue', 'pinia', 'uview-plus', 'echarts', 'sass']
const EXT_TRIES = ['', '.js', '.mjs', '.vue', '.json', '.ts']

// 严格匹配：行首的 import/export ... from 'x'；副作用 import 'x'；动态 import('x')
const SPEC_PATTERNS = [
	/^\s*(?:import|export)\b[^'\n]*?\bfrom\s*['"]([^'"]+)['"]/gm,
	/^\s*import\s+['"]([^'"]+)['"]/gm,
	/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
]

function resolveSpec(spec, fromFile) {
	if (spec.startsWith('@/')) return resolve(ROOT, spec.slice(2))
	if (spec.startsWith('./') || spec.startsWith('../')) return resolve(dirname(fromFile), spec)
	return null
}

function pathExists(base) {
	if (existsSync(base)) return true
	for (const ext of EXT_TRIES) {
		if (ext && existsSync(base + ext)) return true
	}
	for (const ext of ['.js', '.mjs', '.vue', '.json']) {
		if (existsSync(join(base, 'index' + ext))) return true
	}
	return false
}

const problems = []
const barePackages = new Set()

for (const file of files) {
	const src = readFileSync(file, 'utf8')
	const rel = relative(ROOT, file).split(sep).join('/')

	const specs = new Set()
	for (const re of SPEC_PATTERNS) {
		let m
		while ((m = re.exec(src))) specs.add(m[1])
	}

	for (const spec of specs) {
		if (spec.startsWith('@/') || spec.startsWith('./') || spec.startsWith('../')) {
			const base = resolveSpec(spec, file)
			if (!pathExists(base)) problems.push(`[${rel}] 无法解析的 import：${spec}`)
		} else if (!spec.startsWith('node:')) {
			const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
			barePackages.add(pkg)
			const inNodeModules = existsSync(join(ROOT, 'node_modules', pkg))
			const isBuiltin = BUILTIN_PREFIXES.some((p) => pkg === p || pkg.startsWith(p))
			if (!inNodeModules && !isBuiltin) {
				problems.push(`[${rel}] 缺少依赖包：${spec}（node_modules 中不存在）`)
			}
		}
	}

	// B. mr-* 组件标签（仅 .vue 模板）
	if (file.endsWith('.vue')) {
		const tplMatch = src.match(/<template>([\s\S]*?)<\/template>/)
		const tpl = tplMatch ? tplMatch[1] : src
		const tagRe = /<mr-([a-z0-9-]+)/g
		let t
		while ((t = tagRe.exec(tpl))) {
			const name = t[1]
			const compPath = join(ROOT, 'components', `mr-${name}`, `mr-${name}.vue`)
			if (!existsSync(compPath)) {
				problems.push(`[${rel}] 使用了未注册/不存在的组件 <mr-${name}>（期望 components/mr-${name}/mr-${name}.vue）`)
			}
		}
	}
}

console.log(`扫描文件 ${files.length} 个；裸包依赖 ${barePackages.size} 个：${[...barePackages].join(', ')}`)
if (problems.length) {
	console.error('\n发现引用问题：\n')
	problems.forEach((p) => console.error(' - ' + p))
	process.exit(1)
}
console.log('全部通过：所有 import 路径可解析，所有 <mr-*> 组件均存在。')
