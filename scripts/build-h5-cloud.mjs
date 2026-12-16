/**
 * 生产 H5 构建脚本（独立新增，不改动任何现有文件）。
 *
 * 作用：命令行 `uni build` 不会像 HBuilderX 图形界面那样自动注入 uniCloud 空间配置，
 * 直接构建会得到“未关联服务空间”的包。本脚本：
 *   1. 从 HBuilderX 全局关联配置读取当前账号的 alipay 空间（kami1）凭证；
 *   2. 按 @dcloudio/uni-cloud 编译器要求，构造 UNI_CLOUD_PROVIDER（alipay 字段）；
 *   3. 以生产模式调用项目自带的 uni CLI 构建 H5 到 unpackage/dist/build/h5。
 *
 * 用法：node scripts/build-h5-cloud.mjs
 * 说明：凭证仅在构建期注入前端包（uniCloud 前端 SDK 本就需要这些公开配置），
 *       不会写入任何源码或仓库。
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const uniBin = path.join(root, 'node_modules', '@dcloudio', 'vite-plugin-uni', 'bin', 'uni.js')

if (!fs.existsSync(uniBin)) {
  console.error('[build] 未找到 @dcloudio/vite-plugin-uni，请先 npm install')
  process.exit(1)
}

// 1) 读取 HBuilderX 全局项目关联配置
const hxProjectsDir = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'HBuilder X', 'projects')
let space = null
if (fs.existsSync(hxProjectsDir)) {
  for (const hash of fs.readdirSync(hxProjectsDir)) {
    const settingPath = path.join(hxProjectsDir, hash, 'setting.json')
    if (!fs.existsSync(settingPath)) continue
    let cfg
    try { cfg = JSON.parse(fs.readFileSync(settingPath, 'utf8')) } catch { continue }
    const uniCloud = cfg && cfg.uniCloud
    if (!uniCloud) continue
    // 结构：uniCloud[账号邮箱].alipay.spaces[]，selected 为当前选中空间
    // 多空间时可用环境变量 SPACE_ID 显式指定（如 medresearch-w=env-00jy77dhx63j），避免误选旧空间
    const wantSpaceId = (process.env.SPACE_ID || '').trim()
    for (const account of Object.keys(uniCloud)) {
      const alipay = uniCloud[account] && uniCloud[account].alipay
      if (!alipay || !Array.isArray(alipay.spaces) || !alipay.spaces.length) continue
      const selected = alipay.selected
      const found = (wantSpaceId
        ? alipay.spaces.find((s) => s.spaceid === wantSpaceId)
        : alipay.spaces.find((s) => s.spaceid === selected)) || alipay.spaces[0]
      if (found && found.spaceid && found.spaceAppId && found.accessKey && found.secretKey) {
        space = found
        break
      }
    }
    if (space) break
  }
}

if (!space) {
  console.error('[build] 未能从 HBuilderX 配置读取到 alipay 空间凭证。')
  console.error('        请先在 HBuilderX 中对 uniCloud-alipay 目录关联 kami1 空间并登录，再运行本脚本。')
  process.exit(2)
}

// 2) 构造编译器要求的空间数组（alipay 分支字段）
const providerSpaces = [{
  provider: 'alipay',
  id: space.spaceid,
  spaceName: space.name,
  spaceId: space.spaceid,
  spaceAppId: space.spaceAppId,
  accessKey: space.accessKey,
  secretKey: space.secretKey
}]

const env = {
  ...process.env,
  UNI_PLATFORM: 'h5',
  NODE_ENV: 'production',
  UNI_INPUT_DIR: root,
  UNI_OUTPUT_DIR: path.join(root, 'unpackage', 'dist', 'build', 'h5'),
  UNI_CLOUD_PROVIDER: JSON.stringify(providerSpaces)
}

console.log('[build] 使用 uniCloud 空间：', space.name, space.spaceid, '（provider=alipay）')
console.log('[build] 开始生产构建 H5 ->', env.UNI_OUTPUT_DIR)

// 3) 调用 uni CLI 构建（uni build 默认即 production）
//    使用独立的构建专用配置 cli.vite.build.config.js（注册 uni 插件 + 注入 uview 主题变量），
//    不改动开发用的 cli.vite.config.js。
const child = spawn(process.execPath, [uniBin, 'build', '-p', 'h5', '--config', 'cli.vite.build.config.js'], {
  cwd: root,
  env,
  stdio: 'inherit'
})

child.on('exit', (code, signal) => {
  if (signal) console.log(`\n[build] 进程被信号 ${signal} 终止`)
  process.exit(code ?? 0)
})
