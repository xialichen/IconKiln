import { strToU8 } from 'fflate'
import { fontClass } from './fontClass'
import type { SvgEntry } from './svgFile'

export interface FontRequest {
  icons: SvgEntry[]
  format: 'font' | 'both'
  perIconClass: boolean
}

function escapeText(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

const formats = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }

function stylesheet(sources: string[], classes: SvgEntry[]) {
  return `@font-face {
  font-family: "IconKiln";
  src: ${sources.join(',\n       ')};
}
.icon {
  font: normal 400 1em/1 "IconKiln";
}
` + classes.map(({ name, codepoint }) =>
    `.${fontClass(name)}::before { content: "\\${codepoint.toString(16).toUpperCase()}"; }\n`
  ).join('')
}

function demo(icons: SvgEntry[], perIconClass: boolean) {
  const rows = icons.map(({ name, codepoint }) => {
    const hex = codepoint.toString(16).toUpperCase()
    const usage = perIconClass
      ? `<span class="icon ${fontClass(name)}"></span>`
      : `<span class="icon">&#x${hex};</span>`
    return `<li>${usage}<strong>${escapeText(name)}</strong><span>U+${hex}</span>
      <code>${escapeText(usage)}</code></li>`
  })
  return `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8">
<title>图铸 · 图标字体示例</title>
<link rel="stylesheet" href="./style.css">
<style>
  body { max-width: 980px; margin: 48px auto; padding: 0 24px; font: 16px/1.6 system-ui; color: #262825 }
  h1 { font-size: 24px; margin: 0 }
  p { color: #656761 }
  ul { padding: 0; border-top: 2px solid #262825 }
  li { display: grid; grid-template-columns: 64px 1fr 100px 2fr; align-items: center; gap: 16px;
       padding: 18px 0; border-bottom: 1px solid #ddd; overflow-wrap: anywhere }
  .icon { font-size: 48px }
  code { background: #f6f5f1; padding: 8px; border-radius: 5px; user-select: all }
</style>
<h1>图铸 · 图标字体示例</h1>
<p>保留 fonts 目录，在页面中引入 style.css。选中右侧代码即可复制用法。</p>
<ul>${rows.join('\n')}</ul></html>`
}

export function fontFiles({ icons, perIconClass }: FontRequest, fonts: Record<string, Uint8Array>) {
  const files: Record<string, Uint8Array> = {}
  const sources: string[] = []
  const failed: string[] = []
  for (const [ext, format] of Object.entries(formats)) {
    if (!fonts[ext]?.length) {
      failed.push(ext.toUpperCase())
      continue
    }
    const path = 'fonts/icons.' + ext
    files[path] = fonts[ext]
    sources.push(`url("./${path}") format("${format}")`)
  }
  if (!sources.length) throw new Error('未生成可交付的字体')
  files['style.css'] = strToU8(stylesheet(sources, perIconClass ? icons : []))
  files['demo.html'] = strToU8(demo(icons, perIconClass))
  return { files, failed }
}
