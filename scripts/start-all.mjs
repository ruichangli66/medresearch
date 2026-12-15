/**
 * MedResearch AI 一键本地启动（无需 HBuilderX 图形界面）。
 *
 * 做四件事：
 *   1. 启动 Python 统计服务（python-service，端口 8765，使用项目自带 .venv）
 *   2. 启动 H5 开发服务器（端口 8080，命令行 uni 编译器 + cli.vite.config.js）
 *   3. 轮询两个服务的健康检查，就绪后自动用默认浏览器打开 http://127.0.0.1:8080/
 *   4. 保持运行；按 Ctrl+C 会一并关闭两个子进程
 *
 * 用法：
 *   npm start
 *   或双击项目根目录的「启动MedResearch.bat」
 *
 * 说明：
 * - 若某端口已被占用（服务已在运行），不会重复启动，只复用现有服务。
 * - 本脚本只启动“本地可运行”的部分；文献库 / AI / 云同步等云端功能仍需在
 *   HBuilderX 中关联 uniCloud 阿里云服务空间并上传云函数（见 docs/部署说明.md）。
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const H5_PORT = 8080
const PY_PORT = 8765
const H5_URL = `http://127.0.0.1:${H5_PORT}/`
const PY_HEALTH = `http://127.0.0.1:${PY_PORT}/health`

const children = []
const log = (msg) => console.log(`\x1b[36m[启动]\x1b[0m ${msg}`)
const warn = (msg) => console.log(`\x1b[33m[提示]\x1b[0m ${msg}`)

function portOpen(port, host = '127.0.0.1', timeout = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    let done = false
    const finish = (v) => { if (!done) { done = true; socket.destroy(); resolve(v) } }
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    setTimeout(() => finish(false), timeout)
  })
}

async function waitForPort(port, label, timeoutMs = 90000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return true
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`${label} 在 ${timeoutMs / 1000}s 内未监听端口 ${port}`)
}

async function httpOk(url, timeout = 3000) {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeout)
    const res = await fetch(url, { signal: ctrl.signal })
    clearTimeout(t)
    return res.ok
  } catch {
    return false
  }
}

function startPython() {
  const pyDir = path.join(root, 'python-service')
  const venvPython = path.join(pyDir, '.venv', 'Scripts', 'python.exe')
  const pyExe = fs.existsSync(venvPython) ? venvPython : 'python'
  if (!fs.existsSync(pyDir)) {
    warn('未找到 python-service 目录，跳过本地统计服务（数据规律/特点等功能将不可用）')
    return null
  }
  log(`启动 Python 统计服务：${pyExe} run.py`)
  const child = spawn(pyExe, ['run.py'], { cwd: pyDir, stdio: 'inherit', shell: false })
  children.push(child)
  return child
}

function startH5() {
  const uniBin = path.join(root, 'node_modules', '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js')
  if (!fs.existsSync(uniBin)) {
    throw new Error('未找到 @dcloudio/vite-plugin-uni，请先在项目根目录执行 npm install')
  }
  const env = {
    ...process.env,
    UNI_PLATFORM: 'h5',
    NODE_ENV: 'development',
    UNI_INPUT_DIR: root,
    UNI_OUTPUT_DIR: path.join(root, 'unpackage', 'dist', 'dev', 'h5')
  }
  log('启动 H5 开发服务器（首次编译约需 10-30 秒）…')
  const child = spawn(process.execPath, [uniBin, '--config', 'cli.vite.config.js'], {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: false
  })
  children.push(child)
  return child
}

function openBrowser(url) {
  const platform = os.platform()
  let cmd
  if (platform === 'win32') cmd = `start "" "${url}"`
  else if (platform === 'darwin') cmd = `open "${url}"`
  else cmd = `xdg-open "${url}"`
  try {
    spawn(cmd, { shell: true, stdio: 'ignore' })
    log(`已在默认浏览器打开：${url}`)
  } catch (e) {
    warn(`无法自动打开浏览器，请手动访问：${url}（${e.message}）`)
  }
}

async function main() {
  log('MedResearch AI 本地一键启动')
  log(`项目目录：${root}`)

  // 1) Python 服务（已在运行则复用）
  if (await portOpen(PY_PORT)) {
    log(`Python 统计服务已在运行（端口 ${PY_PORT}），直接复用`)
  } else {
    startPython()
  }

  // 2) H5 服务（已在运行则复用）
  if (await portOpen(H5_PORT)) {
    log(`H5 开发服务器已在运行（端口 ${H5_PORT}），直接复用`)
  } else {
    startH5()
  }

  // 3) 等待就绪
  log('等待服务就绪…')
  await waitForPort(H5_PORT, 'H5 开发服务器')
  // H5 端口通了之后，vite 可能还在编译，再用 HTTP 确认根页面可访问
  for (let i = 0; i < 30; i++) {
    if (await httpOk(H5_URL, 4000)) break
    await new Promise((r) => setTimeout(r, 1000))
  }
  const pyReady = await portOpen(PY_PORT)
  if (pyReady) {
    const ok = await httpOk(PY_HEALTH, 4000)
    log(ok ? 'Python 统计服务健康检查通过（/health）' : 'Python 端口已通，但 /health 暂未响应（可能仍在启动）')
  } else {
    warn('Python 统计服务未启动；数据规律/特点等本地统计功能需要它，可稍后单独运行 npm run py:start')
  }

  // 4) 打开浏览器
  await new Promise((r) => setTimeout(r, 1500))
  openBrowser(H5_URL)

  log('============================================================')
  log('  启动完成！浏览器应已打开 http://127.0.0.1:8080/')
  log('  登录页可点「免登录本地演示」直接进入；')
  log('  关闭本窗口或按 Ctrl+C 将停止所有本地服务。')
  log('============================================================')
}

function shutdown() {
  for (const c of children) {
    try { c.kill('SIGINT') } catch { /* ignore */ }
  }
  setTimeout(() => process.exit(0), 500)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('exit', () => { for (const c of children) { try { c.kill() } catch { /* ignore */ } } })

main().catch((e) => {
  console.error('\x1b[31m[启动失败]\x1b[0m', e.message)
  shutdown()
  process.exit(1)
})
