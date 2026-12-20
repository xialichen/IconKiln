import CanvasKitInit from 'canvaskit-wasm'
import { archive } from './archive'
import { fontFiles, type FontRequest } from './fontFiles'
import { outline } from './outline'
import script from './font.py?raw'

async function prepare() {
  const base = new URL(import.meta.env.DEV ? '/assets/font-runtime/' : './font-runtime/', self.location.href).href
  const { loadPyodide }: typeof import('pyodide') = await import(/* @vite-ignore */ base + 'pyodide.mjs')
  const [py, sk] = await Promise.all([
    loadPyodide({ indexURL: base, packageBaseUrl: base }),
    CanvasKitInit({ locateFile: file => base + file }),
  ])
  await py.loadPackage(['fonttools', 'brotli'])
  py.runPython('import fontTools')
  return { py, sk }
}

prepare().then(({ py, sk }) => {
  self.onmessage = ({ data }: MessageEvent<FontRequest>) => {
    try {
      const rows = data.icons.map(({ codepoint, svg }) => ({ codepoint, ...outline(sk, svg) }))
      py.globals.set('icon_data', JSON.stringify(rows))
      const fonts = py.runPython(script)
      try {
        const { files, failed } = fontFiles(data, fonts.toJs())
        const zip = archive(data.icons, data.format, files)
        self.postMessage({ zip, failed }, { transfer: [zip.buffer] })
      } finally {
        fonts.destroy()
      }
    } catch {
      self.postMessage('failed')
    } finally {
      py.globals.delete('icon_data')
    }
  }
  self.postMessage('ready')
}, () => self.postMessage('failed'))
