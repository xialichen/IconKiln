import { extname } from 'node:path'
import { defineConfig } from 'vite'
import { fontAssets } from './scripts/font-assets.mjs'

// Pyodide 按固定相对路径读模块、WASM 和安装包。与 Worker 一起放入本次构建目录。
export default defineConfig(async () => {
  const files = await fontAssets()
  const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' }
  let directory
  return {
    // 预先优化 Worker 的模块，避免开发时第一次导入或生成字体触发整页刷新。
    optimizeDeps: { include: ['css-tree', 'saxen', 'canvaskit-wasm', 'fflate'] },
    worker: { format: 'es' },
    plugins: [{
      name: 'font-assets',
      configResolved(config) {
        directory = config.build.assetsDir + '/font-runtime/'
      },
      configureServer(server) {
        server.middlewares.use('/assets/font-runtime', (request, response, next) => {
          const file = request.url.slice(1)
          if (!files.has(file)) return next()
          response.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
          response.end(files.get(file))
        })
      },
      generateBundle() {
        for (const [name, source] of files) {
          this.emitFile({ type: 'asset', fileName: directory + name, source })
        }
      },
    }],
  }
})
