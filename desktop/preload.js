/**
 * 预加载脚本：在页面上下文暴露最小的桌面环境标记。
 * 保持 contextIsolation 开启、nodeIntegration 关闭，仅暴露只读信息。
 */
const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('medresearchDesktop', {
  isDesktop: true,
  platform: process.platform,
  version: '0.1.0'
})
