import { hash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

export async function openExport(page: Page) {
  const toggle = page.getByRole('button', { name: /^导出设置/ })
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
  const panel = page.getByRole('region', { name: '导出设置' })
  await expect(panel).toBeVisible()
  return panel
}

type Entry = { name: string; codepoint: number; svg: string }

async function reader() {
  const { loadPyodide } = await import('pyodide')
  const py = await loadPyodide({ indexURL: resolve('dist/assets/font-runtime') })
  await py.loadPackage(['fonttools', 'brotli'])
  return py
}

let tools: ReturnType<typeof reader> | undefined
const formats = ['ttf', 'otf', 'woff', 'woff2']

async function inspectFonts(folder: string, expected: Entry[]) {
  // 从磁盘重新解析四份字体，避免示例页回退或 assets 缓存掩盖损坏的文件。
  const py = await (tools ??= reader())
  for (const ext of formats) {
    const font = await readFile(join(folder, 'fonts', 'icons.' + ext))
    py.globals.set('sample', new Uint8Array(font))
    const map = JSON.parse(py.runPython(`
from io import BytesIO
import json
from fontTools.ttLib import TTFont
font = TTFont(BytesIO(sample.to_py()))
codes = font.getBestCmap()
assert len(set(codes.values())) == len(codes)
assert all(font.getGlyphID(g) > 0 for g in codes.values())
json.dumps([font.flavor, "CFF " in font, sorted(codes)])
`))
    expect(map, ext).toEqual([ext.startsWith('woff') ? ext : null, ext === 'otf',
      expected.map(icon => icon.codepoint).sort((a, b) => a - b)])
  }
}

async function inspectDemo(page: Page, folder: string, expected: Entry[]) {
  const tab = await page.context().newPage()
  try {
    await tab.goto(pathToFileURL(join(folder, 'demo.html')).href)
    const rows = await tab.locator('.icon').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node, '::before')
      return [node.className, style.fontFamily, style.content.slice(1, -1).codePointAt(0),
        node.nextElementSibling?.textContent, node.nextElementSibling?.nextElementSibling?.textContent]
    }))
    expect(rows).toEqual(expected.map(({ name, codepoint }) => [
      'icon icon-' + name, 'IconKiln', codepoint, name, 'U+' + codepoint.toString(16).toUpperCase(),
    ]))
    await expect(tab.locator('.icon').first()).toBeVisible()
    await tab.screenshot({ path: join(folder, 'demo.png') })
  } finally {
    await tab.close()
  }
}

export async function checkDelivery(page: Page, path: string, expected: Entry[], kind: 'svg' | 'font' | 'both', filenamePrefix = '') {
  const bytes = await readFile(path)
  const zip = unzipSync(bytes)
  const icons = expected.map(({ name, codepoint, svg }) => {
    const entry = { name, codepoint, svg }
    if (kind === 'font') return entry
    const file = (kind === 'both' ? 'svg/' : '') + filenamePrefix + name + '.svg'
    expect(strFromU8(zip[file]), file).toEqual(svg)
    return { ...entry, file }
  })
  expect(JSON.parse(strFromU8(zip['icons.json']))).toEqual({ kind: 'iconkiln.icons', version: 1, icons })
  const paths = icons.flatMap(icon => 'file' in icon ? [icon.file] : [])
  const prefix = kind === 'both' ? 'font/' : ''
  const fontFiles = ['style.css', 'demo.html', ...formats.map(ext => 'fonts/icons.' + ext)]
  if (kind !== 'svg') paths.push(...fontFiles.map(file => prefix + file))
  expect(Object.keys(zip).sort()).toEqual([...paths, 'icons.json'].sort())
  // 只解压由固定样本清单推导出的路径。
  const target = path.slice(0, -4)
  const folder = join(target, prefix)
  expect(filenamePrefix).toMatch(/^[a-z0-9-]*$/)
  expect(expected.every(entry => /^[a-z0-9-]+$/.test(entry.name))).toBeTruthy()
  await mkdir(target, { recursive: true })
  if (kind === 'both') await mkdir(join(target, 'svg'), { recursive: true })
  if (kind !== 'svg') await mkdir(join(folder, 'fonts'), { recursive: true })
  await writeFile(join(target, 'icons.json'), zip['icons.json'])
  for (const file of paths) await writeFile(join(target, file), zip[file])
  if (kind !== 'svg') {
    for (const ext of formats) expect(strFromU8(zip[prefix + 'style.css'])).toContain('./fonts/icons.' + ext + '"')
    await inspectFonts(folder, expected)
    await inspectDemo(page, folder, expected)
  }
  return { bytes: bytes.length, sha256: hash('sha256', bytes), files: Object.keys(zip).length }
}
