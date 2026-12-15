/**
 * 命令行一键启动 H5 开发服务器（无需打开 HBuilderX 图形界面）。
 * 用法：
 *   node scripts/dev-h5.mjs
 *   或 npm run dev:h5:cli
 *
 * 说明：
 * - 本项目是 HBuilderX 根目录结构（manifest.json / pages.json 在项目根，而非 src/），
 *   因此必须显式设置 UNI_INPUT_DIR 为项目根，否则 uni CLI 会去找 src/manifest.json 报错。
 * - 使用独立的 cli.vite.config.js，避免影响 HBuilderX 图形化“运行到浏览器”。
 * - 端口 8080，/pyapi 代理到本地 Python 统计服务 8765（见 cli.vite.config.js）。
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const uniBin = path.join(root, 'node_modules', '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js')

if (!fs.existsSync(uniBin)) {
  console.error('[启动失败] 未找到 @dcloudio/vite-plugin-uni。')
  console.error('请先在项目根目录执行：npm install')
  process.exit(1)
}

const env = {
  ...process.env,
  UNI_PLATFORM: 'h5',
  NODE_ENV: 'development',
  UNI_INPUT_DIR: root,
  UNI_OUTPUT_DIR: path.join(root, 'unpackage', 'dist', 'dev', 'h5')
}

console.log('[MedResearch AI] 启动 H5 开发服务器：http://127.0.0.1:8080/')
console.log('[MedResearch AI] 如页面数据统计需要本地 Python 服务，请另运行：npm run py:start')

const child = spawn(process.execPath, [uniBin, '--config', 'cli.vite.config.js'], {
  cwd: root,
  env,
  stdio: 'inherit'
})

child.on('exit', (code, signal) => {
  if (signal) console.log(`\n[H5] 进程被信号 ${signal} 终止`)
  process.exit(code ?? 0)
})

const stop = () => child.kill('SIGINT')
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
