import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

// 仅用于“生产 H5 构建”的独立配置（由 scripts/build-h5-cloud.mjs 调用）。
// 不修改、不影响开发用的 cli.vite.config.js 与 HBuilderX 图形化运行。
//
// 为什么需要它：
// 1. 必须注册 @dcloudio/vite-plugin-uni，否则 .vue 无法解析；
// 2. uview-plus 组件的 scoped 样式直接引用 $u-primary 等 SCSS 变量，
//    这些变量只在 uview-plus/theme.scss 定义；HBuilderX 图形化运行时会注入，
//    命令行生产构建需在此通过 additionalData 显式注入（只影响本次构建产物，不改源码）。
//    uni 编译器会把项目根 uni.scss 内容 + 这里的 additionalData 拼接后注入每个组件。
export default defineConfig({
  plugins: [uni()],
  css: {
    preprocessorOptions: {
      scss: {
        // 注入 uview-plus 主题变量（仅变量定义，不含实际样式类，避免重复打包）
        additionalData: `@import "@/node_modules/uview-plus/theme.scss";\n`
      }
    }
  },
  build: {
    // 生产构建输出目录由脚本通过 UNI_OUTPUT_DIR 指定，这里仅关闭 sourcemap 减小体积
    sourcemap: false
  }
})
