import { openExport } from './fixtures/delivery'
import { isolateClipboard } from './fixtures/clipboard'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { pasteSvg } from './fixtures/importSvg'

const house = '<svg viewBox="-12 -12 24 24"><path d="M-10 -2L0 -10L10 -2V10H-10Z"/></svg>'
const dot = '<svg viewBox="0 0 64 32"><circle cx="32" cy="16" r="8"/></svg>'
const formats = ['otf', 'ttf', 'woff', 'woff2']

async function download(page: Page, name: string, target: string) {
  const pending = page.waitForEvent('download', { timeout: 15_000 })
  await page.getByRole('button', { name, exact: true }).click()
  await (await pending).saveAs(target)
  return unzipSync(await readFile(target))
}

test('选用图标字体才准备同源工具，准备期间可入库，失败可交付 SVG 和重试', async ({ page, baseURL }, info) => {
  test.setTimeout(90_000)
  const resources: URL[] = []
  page.context().on('request', request => {
    if (/pyodide|canvaskit|fonttools|python_stdlib|\.wasm|\.whl/.test(request.url())) resources.push(new URL(request.url()))
  })
  await page.goto('/')
  await pasteSvg(page, 'house', house)
  await openExport(page)
  await download(page, '导出 SVG ZIP', info.outputPath('before.zip'))
  expect(resources).toEqual([])

  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  await page.context().route(/fonttools.*\.whl$/, async route => {
    await paused
    await route.abort()
  }, { times: 1 })
  const select = page.getByRole('button', { name: '图标字体', exact: true })
  await expect(select).toBeVisible()
  await select.click()
  try {
    await expect(page.getByText(/正在准备字体工具/)).toBeVisible()
    await pasteSvg(page, 'dot', dot)
  } finally {
    resume()
  }
  await openExport(page)
  await expect(page.getByText(/字体工具准备失败/)).toBeVisible({ timeout: 30_000 })
  const files = await download(page, '导出 SVG ZIP', info.outputPath('after.zip'))
  expect(Object.keys(files).sort()).toEqual(['dot.svg', 'house.svg', 'icons.json'])
  await page.getByRole('button', { name: '重试准备' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  expect(resources.filter(url => /fonttools.*\.whl$/.test(url.pathname))).toHaveLength(2)
  expect(resources.some(url => /brotli.*\.whl$/.test(url.pathname))).toBe(true)
  for (const asset of ['pyodide.asm.wasm', 'canvaskit.wasm', 'python_stdlib.zip']) {
    expect(resources.some(url => url.pathname.endsWith(asset)), asset).toBe(true)
  }
  for (const url of resources) {
    expect(url.origin).toBe(baseURL)
    expect(url.pathname).toMatch(/^\/assets\//)
  }
})

test('切换范围同步更新字体包和示例，空范围禁用下载', async ({ page }, info) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await pasteSvg(page, 'house', house)
  await pasteSvg(page, 'dot', dot)
  await page.getByRole('button', { name: '标记 house' }).click()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByRole('button', { name: '图标字体' }).click()
  const button = page.getByRole('button', { name: '下载字体 ZIP' })
  await expect(button).toBeEnabled({ timeout: 30_000 })
  await page.getByRole('radio', { name: '当前选中' }).check()
  await expect(button).toBeDisabled()
  await page.getByRole('button', { name: '查看 dot' }).click()
  for (const [scope, name, codepoint] of [['当前选中', 'dot', 0xf002], ['已标记', 'house', 0xf001]] as const) {
    await page.getByRole('radio', { name: scope }).check()
    const zip = await download(page, '下载字体 ZIP', info.outputPath(name + '.zip'))
    expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
      { name, codepoint, svg: await librarySvg(page, name) },
    ])
    expect(strFromU8(zip['demo.html'])).toContain('U+' + codepoint.toString(16).toUpperCase())
    expect(strFromU8(zip['demo.html'])).not.toContain(name === 'dot' ? 'U+F001' : 'U+F002')
  }
})

async function librarySvg(page: Page, name: string) {
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  const src = await page.getByRole('region', { name: '图标详情' }).getByRole('img').getAttribute('src')
  return decodeURIComponent(src!.split(',')[1])
}

async function openDemo(page: Page, info: TestInfo, folder: string, files: Record<string, Uint8Array>) {
  await mkdir(info.outputPath(folder, 'fonts'), { recursive: true })
  for (const [file, data] of Object.entries(files)) await writeFile(info.outputPath(folder, file), data)
  const demo = await page.context().newPage()
  await demo.goto(pathToFileURL(info.outputPath(folder, 'demo.html')).href)
  return demo
}

async function pixels(demo: Page, format = 'demo') {
  return demo.locator('.icon').evaluateAll(async (nodes, ext) => {
    if (ext !== 'demo') {
      // 每个字体族只给一个文件，避免浏览器回退到包中其他格式。
      const face = new FontFace('only-' + ext, 'url("./fonts/icons.' + ext + '")')
      document.fonts.add(await face.load())
    }
    const ctx = document.createElement('canvas').getContext('2d')!
    return Promise.all(nodes.map(async node => {
      const font = '100px ' + (ext === 'demo' ? getComputedStyle(node).fontFamily : 'only-' + ext)
      const text = node.textContent!
      const faces = await document.fonts.load(font, text)
      ctx.clearRect(0, 0, 100, 100)
      ctx.font = font
      ctx.fillText(text, 0, 85)
      const points = [[50, 20], [18, 20], [18, 78], [50, 50], [95, 95]]
      return [faces.length, ...points.map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3] > 127)]
    }))
  }, format)
}

test('解压后从磁盘单独加载四种字体，按原码位绘出屋顶与圆点，重开后交付不改变库内 SVG', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  const name = '屋顶 & <b>家</b>'
  await pasteSvg(page, name, house)
  await pasteSvg(page, 'dot', house)
  const dotButton = page.getByRole('button', { name: '查看 dot', exact: true })
  await dotButton.click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F002')
  await page.getByRole('button', { name: '删除图标' }).click()
  await expect(dotButton).toBeHidden()
  await pasteSvg(page, 'dot', dot)
  await expect(dotButton).toHaveAttribute('aria-pressed', 'false')
  const icons = [
    { name, codepoint: 0xf001, svg: await librarySvg(page, name) },
    { name: 'dot', codepoint: 0xf003, svg: await librarySvg(page, 'dot') },
  ]

  let prior: Uint8Array | undefined
  for (const folder of ['first', 'reopen']) {
    await openExport(page)
    await page.getByRole('button', { name: '图标字体', exact: true }).click()
    await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
    const files = await download(page, '下载字体 ZIP', info.outputPath(folder + '.zip'))
    const paths = formats.map(ext => 'fonts/icons.' + ext)
    expect(Object.keys(files).sort()).toEqual(['demo.html', ...paths, 'icons.json', 'style.css'])
    expect(JSON.parse(strFromU8(files['icons.json']))).toEqual({ kind: 'iconkiln.icons', version: 1, icons })
    expect(strFromU8(files['style.css'])).not.toContain('.icon-dot')
    for (const path of paths) expect(strFromU8(files['style.css'])).toContain('./' + path + '"')
    const otf = Buffer.from(files['fonts/icons.otf'])
    expect(otf.toString('ascii', 0, 4)).toBe('OTTO')
    expect(otf.includes('CFF ')).toBe(true)
    for (const [ext, signature] of [['woff', 'wOFF'], ['woff2', 'wOF2']]) {
      const font = Buffer.from(files['fonts/icons.' + ext])
      expect(font.toString('ascii', 0, 4)).toBe(signature)
      expect(font.readUInt32BE(4)).toBe(0x00010000)
    }
    const ttf = files['fonts/icons.ttf']
    expect(Array.from(ttf.slice(0, 4))).toEqual([0, 1, 0, 0])
    expect(Buffer.from(ttf).includes('glyf')).toBe(true)
    expect(Buffer.from(ttf).includes('cmap')).toBe(true)
    if (prior) expect(ttf).toEqual(prior)
    prior = ttf
    const demo = await openDemo(page, info, folder, files)
    await expect(demo.getByText(name, { exact: true })).toBeVisible()
    await expect(demo.getByText('dot', { exact: true })).toBeVisible()
    for (const code of ['F001', 'F003']) {
      await expect(demo.getByText('U+' + code, { exact: true })).toBeVisible()
      await expect(demo.getByText('<span class="icon">&#x' + code + ';</span>')).toBeVisible()
    }
    await expect(demo.locator('.icon')).toHaveText(['\uf001', '\uf003'])
    for (const format of ['demo', ...formats]) {
      expect(await pixels(demo, format), format).toEqual([
        [1, true, false, true, true, false], [1, false, false, false, true, false],
      ])
    }
    await demo.screenshot({ path: info.outputPath(folder, 'demo.png') })
    await demo.close()
    await page.reload()
    for (const icon of icons) expect(await librarySvg(page, icon.name)).toBe(icon.svg)
  }
  // 两次交付后，撤销一步仍然直接回到入库最后一枚图标之前。
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('button', { name: '查看 dot' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查看 ' + name })).toBeVisible()
  await page.getByRole('button', { name: '重做', exact: true }).click()
  expect(await librarySvg(page, 'dot')).toBe(icons[1].svg)
})

test('缺少 Brotli 时提示 WOFF2 失败，磁盘示例页只用成功文件，重试可补齐四种格式', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.context().route(/brotli.*\.whl$/, route => route.abort(), { times: 1 })
  await page.goto('/')
  await pasteSvg(page, 'house', house)
  const icon = { name: 'house', codepoint: 0xf001, svg: await librarySvg(page, 'house') }
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  const button = page.getByRole('button', { name: '下载字体 ZIP' })
  await expect(button).toBeEnabled({ timeout: 30_000 })
  const files = await download(page, '下载字体 ZIP', info.outputPath('partial.zip'))
  await expect(page.getByRole('alert')).toContainText(/WOFF2.*失败/)
  expect(Object.keys(files).sort()).toEqual([
    'demo.html', 'fonts/icons.otf', 'fonts/icons.ttf', 'fonts/icons.woff', 'icons.json', 'style.css',
  ])
  expect(JSON.parse(strFromU8(files['icons.json'])).icons).toEqual([icon])
  for (const file of ['style.css', 'demo.html']) expect(strFromU8(files[file])).not.toContain('woff2')
  const demo = await openDemo(page, info, 'partial', files)
  await expect(demo.getByText('U+F001')).toBeVisible()
  expect(await pixels(demo)).toEqual([[1, true, false, true, true, false]])
  await demo.close()

  await page.getByRole('button', { name: '重试准备' }).click()
  await expect(button).toBeEnabled({ timeout: 30_000 })
  const retry = await download(page, '下载字体 ZIP', info.outputPath('retry.zip'))
  for (const ext of formats) expect(retry['fonts/icons.' + ext]?.length).toBeGreaterThan(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('SVG 的轮廓超出所有字体可表达的范围时不下载空包，可交付 SVG 并调整范围重试', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await pasteSvg(page, 'house', house)
  await page.getByRole('button', { name: '标记 house' }).click()
  // SVG 画布内有可见图形，折算成字体单位后远端的轮廓坐标超出有符号 16 位范围。
  await pasteSvg(page, 'edge', '<svg viewBox="0 0 20 20"><rect width="4096" height="4096"/></svg>')
  const svg = await librarySvg(page, 'edge')
  const downloads: string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  const button = page.getByRole('button', { name: '下载字体 ZIP' })
  await button.click({ timeout: 30_000 })
  await expect(page.getByRole('alert')).toContainText(/全部字体生成失败.*SVG/)
  expect(downloads).toEqual([])
  const files = await download(page, '导出 SVG ZIP', info.outputPath('fallback.zip'))
  expect(Object.keys(files).sort()).toEqual(['edge.svg', 'house.svg', 'icons.json'])
  expect(strFromU8(files['edge.svg'])).toBe(svg)

  await page.getByRole('radio', { name: '已标记' }).check()
  await page.getByRole('button', { name: '重试准备' }).click()
  await expect(button).toBeEnabled({ timeout: 30_000 })
  const retry = await download(page, '下载字体 ZIP', info.outputPath('retry.zip'))
  for (const ext of formats) expect(retry['fonts/icons.' + ext]?.length).toBeGreaterThan(0)
  expect(downloads).toHaveLength(2)
})

async function inspectGlyphs(demo: Page, samples: [number, number, string | null][][]) {
  for (const ext of ['demo', ...formats]) {
    const result = await demo.locator('.icon').evaluateAll(async (nodes, { ext, samples }) => {
      if (ext !== 'demo') {
        const face = new FontFace('only-' + ext, 'url("./fonts/icons.' + ext + '")')
        document.fonts.add(await face.load())
      }
      const ctx = document.createElement('canvas').getContext('2d')!
      const font = '100px ' + (ext === 'demo' ? getComputedStyle(nodes[0]).fontFamily : 'only-' + ext)
      if (!(await document.fonts.load(font, nodes[0].textContent!)).length) throw Error('无法加载字体')
      ctx.font = font
      return nodes.map((node, i) => {
        ctx.clearRect(0, 0, 100, 100)
        ctx.fillText(node.textContent!, 0, 85)
        // 空采样列表要求整个字框透明，防止文字回退或遗留旧轮廓。
        if (!samples[i].length && ctx.getImageData(0, 0, 100, 100).data.some(v => v > 0)) {
          throw Error(ext + ' 应为空字形')
        }
        return samples[i].map(([x, y]) => {
          const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data
          return a < 128 ? null : [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')
        })
      })
    }, { ext, samples })
    expect(result, ext).toEqual(samples.map(points => points.map(([, , color]) => color)))
  }
}

test('四种字形在变换前展开描边，保留圆环边缘、端帽和折线开口', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await pasteSvg(page, 'ring', `<svg viewBox="0 0 100 100" stroke="black" fill="none">
    <g transform="translate(10,10) scale(2,1)" stroke-width="8">
      <circle transform="translate(5,0)" cx="15" cy="22" r="14"/>
    </g>
    <line x1="20" y1="65" x2="80" y2="65" stroke-width="12" stroke-linecap="round"/>
    <polyline points="20,80 50,95 80,80" stroke-width="6"/>
  </svg>`)
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  const files = await download(page, '下载字体 ZIP', info.outputPath('stroke.zip'))
  const demo = await openDemo(page, info, 'stroke', files)
  const ink = '000000'
  await inspectGlyphs(demo, [[
    [10, 32, null], [16, 32, ink], [27, 32, ink], [33, 32, null], [50, 32, null], [82, 32, ink],
    [50, 11, null], [50, 17, ink], [50, 25, null], [50, 46, ink],
    [16, 65, ink], [14, 59, null], [50, 65, ink], [50, 80, null], [50, 94, ink],
  ]])
})

test('按各自填充规则保留孔洞，交叠的独立图形不会因绕向相反抵消', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await pasteSvg(page, 'holes', `<svg viewBox="0 0 100 100">
    <g fill-rule="evenodd">
      <path d="M5 5H45V45H5Z M15 15H35V35H15Z"/>
      <path fill-rule="nonzero" transform="matrix(1 0 0 1 50 0)" d="M5 5H45V45H5Z M15 15H35V35H15Z"/>
    </g>
    <path d="M5 55H45V95H5Z M15 65V85H35V65Z"/>
    <rect x="55" y="55" width="25" height="40"/>
    <path d="M70 55V95H95V55Z"/>
  </svg>`)
  await pasteSvg(page, 'corner', `<svg viewBox="0 0 100 100">
    <path fill-rule="evenodd" d="M0 0H74V26H0Z M17 5H54V18H17Z"/>
  </svg>`)
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  const files = await download(page, '下载字体 ZIP', info.outputPath('holes.zip'))
  const demo = await openDemo(page, info, 'holes', files)
  const ink = '000000'
  await inspectGlyphs(demo, [[
    [10, 25, ink], [25, 25, null], [60, 25, ink], [75, 25, ink], [50, 25, null],
    [10, 75, ink], [25, 75, null], [60, 75, ink], [75, 75, ink], [90, 75, ink],
  ], [[10, 10, ink], [30, 10, null], [65, 10, ink]]])
})

async function fontTables(files: Record<string, Uint8Array>) {
  // 从已下载的文件单独读取四种格式，不依赖工作台返回的码位或检查结果。
  const { loadPyodide } = await import('pyodide')
  const py = await loadPyodide({ indexURL: resolve('dist/assets/font-runtime') })
  await py.loadPackage(['fonttools', 'brotli'])
  return formats.map(ext => {
    py.globals.set('blob', files['fonts/icons.' + ext])
    return JSON.parse(py.runPython(`
import json
from io import BytesIO
from fontTools.ttLib import TTFont
font = TTFont(BytesIO(blob.to_py()))
json.dumps({
    'codes': sorted(font.getBestCmap()),
    'colr': font['COLR'].version if 'COLR' in font else None,
    'palette': 'CPAL' in font,
})`))
  })
}

test('纯色分层用 COLR v0 和 CPAL，四种格式均按绘制顺序着色，图层不占码位', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await pasteSvg(page, 'duo', `<svg viewBox="0 0 100 100" fill="red">
    <rect x="5" y="10" width="60" height="80"/>
    <g color="#00f">
      <rect x="35" y="10" width="60" height="80" fill="currentColor" stroke="rgb(255,0,0)" stroke-width="6"/>
    </g>
  </svg>`)
  await pasteSvg(page, 'dot', dot)
  await pasteSvg(page, 'overlap', `<svg viewBox="0 0 100 100">
    <rect width="100" height="100" fill="red"/>
    <path fill="blue" fill-rule="evenodd" d="M5 5H65V55H5Z M35 25H95V75H35Z"/>
  </svg>`)
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  const files = await download(page, '下载字体 ZIP', info.outputPath('layers.zip'))
  const demo = await openDemo(page, info, 'layers', files)
  await expect(demo.locator('.icon')).toHaveText(['\uf001', '\uf002', '\uf003'])
  await inspectGlyphs(demo, [
    [[15, 50, 'ff0000'], [50, 50, '0000ff'], [80, 50, '0000ff'], [94, 50, 'ff0000'], [10, 5, null]],
    [[50, 50, '000000'], [90, 50, null]],
    [[15, 40, '0000ff'], [50, 40, 'ff0000'], [80, 40, '0000ff']],
  ])
  for (const tables of await fontTables(files)) {
    expect(tables).toEqual({ codes: [0xf001, 0xf002, 0xf003], colr: 0, palette: true })
  }
})

test('复用图形按引用位置和继承颜色绘制，不把定义或透明图形画进字体', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await pasteSvg(page, 'tiles', `<svg viewBox="0 0 100 100">
    <defs>
      <g id="tile"><rect width="20" height="20"/></g>
      <svg id="nested" viewBox="-5 -5 10 10"><circle r="4"/></svg>
    </defs>
    <g transform="rotate(90 50 50)" fill="#ff9000">
      <use href="#tile" x="20" y="10"/>
      <use href="#tile" fill="blue" x="50" y="60"/>
    </g>
    <use href="#nested" x="60" y="60" width="40" height="40"/>
    <rect width="100%" height="100%" opacity="0"/>
    <rect y="90%" width="25%" height="10%"/>
  </svg>`)
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  const files = await download(page, '下载字体 ZIP', info.outputPath('tiles.zip'))
  const demo = await openDemo(page, info, 'tiles', files)
  await inspectGlyphs(demo, [[
    [10, 10, null], [80, 30, 'ff9000'], [30, 60, '0000ff'], [50, 50, null],
    [80, 80, '000000'], [59, 80, null], [10, 95, '000000'], [30, 95, null],
  ]])
})

test('下载前按范围提示损失，渐变转为单色，纯文字替换后保留码位、空字形和库内 SVG', async ({ page }, info) => {
  test.setTimeout(90_000)
  await isolateClipboard(page)
  await page.goto('/')
  await pasteSvg(page, 'letter', house)
  await page.getByRole('button', { name: '查看 letter' }).click()
  await openExport(page)
  await page.getByRole('button', { name: '图标字体' }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
  await download(page, '下载字体 ZIP', info.outputPath('original.zip'))
  await page.getByRole('button', { name: '替换图形' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill('<svg viewBox="0 0 100 100"><text x="10" y="80" font-size="74">A</text></svg>')
  await dialog.getByRole('button', { name: '确认替换' }).click()
  await pasteSvg(page, 'sunset', `<svg viewBox="0 0 100 100">
    <defs>
      <linearGradient id="p"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
      <clipPath id="window"><rect width="75" height="100"/></clipPath>
      <mask id="veil"><rect width="100" height="75" fill="white"/></mask>
    </defs>
    <g clip-path="url(#window)" mask="url(#veil)">
      <rect x="20" y="20" width="60" height="60" style="fill:url(#p)"/>
    </g>
  </svg>`)
  const icons = [
    { name: 'letter', codepoint: 0xf001, svg: await librarySvg(page, 'letter') },
    { name: 'sunset', codepoint: 0xf002, svg: await librarySvg(page, 'sunset') },
  ]
  await openExport(page)
  const warnings = page.getByRole('region', { name: '字体转换提示' })
  await expect(warnings).toContainText(/letter.*文字.*码位.*空字形/)
  await expect(warnings).toContainText(/sunset.*渐变.*单色/)
  await expect(warnings).toContainText(/sunset.*裁剪.*蒙版/)
  await page.getByRole('button', { name: '标记 letter' }).click()
  await page.getByRole('radio', { name: '已标记' }).check()
  await expect(warnings).toContainText('letter')
  await expect(warnings).not.toContainText('sunset')
  await page.getByRole('radio', { name: '全部' }).check()
  const files = await download(page, '下载字体 ZIP', info.outputPath('loss.zip'))
  expect(JSON.parse(strFromU8(files['icons.json'])).icons).toEqual(icons)
  const demo = await openDemo(page, info, 'loss', files)
  await expect(demo.locator('.icon')).toHaveText(['\uf001', '\uf002'])
  await inspectGlyphs(demo, [[], [[5, 5, null], [30, 50, '000000'], [65, 50, '000000'], [91, 91, null]]])
  for (const tables of await fontTables(files)) expect(tables.codes).toEqual([0xf001, 0xf002])
  await demo.close()
  await page.bringToFront()
  for (const icon of icons) {
    await page.getByRole('button', { name: '查看 ' + icon.name }).click()
    await page.getByRole('button', { name: '复制 SVG' }).click()
    await expect(page.getByText('已复制')).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(icon.svg)
  }
  await page.getByRole('button', { name: '查看 letter' }).click()
  await page.getByRole('button', { name: '替换图形' }).click()
  await dialog.getByLabel('SVG 源码').fill(dot)
  await dialog.getByRole('button', { name: '确认替换' }).click()
  await expect(warnings).not.toContainText('letter')
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F001')
})
