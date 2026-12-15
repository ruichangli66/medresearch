import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

// 命令行（npm run dev:h5:cli）专用配置。
// HBuilderX 图形化“运行到浏览器”不会读取本文件，二者互不影响。
// 端口与 /pyapi 代理与 manifest.json 的 h5.devServer 保持一致。
export default defineConfig({
  plugins: [uni()],
  server: {
    host: '127.0.0.1',
    port: 8080,
    strictPort: true,
    proxy: {
      '/pyapi': {
        target: 'http://127.0.0.1:8765',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/pyapi/, '')
      }
    }
  }
})
