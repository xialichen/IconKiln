import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

const house = '<svg viewBox="-12 -12 24 24"><path d="M-10 -2L0 -10L10 -2V10H-10Z"/></svg>'
const dot = '<svg viewBox="0 0 64 32"><circle cx="32" cy="16" r="8"/></svg>'
const formats = ['otf', 'ttf', 'woff', 'woff2']

async function add(page: Page, name: string, source: string) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill(source)
  await dialog.getByLabel('图标名称').fill(name)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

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
  await add(page, 'house', house)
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
    await add(page, 'dot', dot)
  } finally {
    resume()
  }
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
  await add(page, 'house', house)
  await add(page, 'dot', dot)
  await page.getByRole('button', { name: '标记 house' }).click()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByRole('button', { name: '图标字体' }).click()
  const button = page.getByRole('button', { name: '下载字体 ZIP' })
  await expect(button).toBeEnabled({ timeout: 30_000 })
  await page.getByRole('radio', { name: '当前选中' }).check()
  await expect(button).toBeDisabled()
  await page.getByRole('checkbox', { name: '选中 dot' }).check()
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
  await add(page, name, house)
  await add(page, '停用', house)
  await page.getByRole('button', { name: '删除图标' }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await add(page, 'dot', dot)
  const icons = [
    { name, codepoint: 0xf001, svg: await librarySvg(page, name) },
    { name: 'dot', codepoint: 0xf003, svg: await librarySvg(page, 'dot') },
  ]

  let prior: Uint8Array | undefined
  for (const folder of ['first', 'reopen']) {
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
  await add(page, 'house', house)
  const icon = { name: 'house', codepoint: 0xf001, svg: await librarySvg(page, 'house') }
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
  await add(page, 'house', house)
  await page.getByRole('button', { name: '标记 house' }).click()
  // SVG 画布内有可见图形，折算成字体单位后远端的轮廓坐标超出有符号 16 位范围。
  await add(page, 'edge', '<svg viewBox="0 0 20 20"><rect width="4096" height="4096"/></svg>')
  const svg = await librarySvg(page, 'edge')
  const downloads: string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await page.getByRole('button', { name: '图标字体' }).click()
  const button = page.getByRole('button', { name: '下载字体 ZIP' })
  await button.click({ timeout: 30_000 })
  await expect(page.getByRole('alert')).toContainText(/全部字体生成失败.*SVG/)
  expect(downloads).toEqual([])
  const files = await download(page, '导出 SVG ZIP', info.outputPath('fallback.zip'))
  expect(Object.keys(files).sort()).toEqual(['edge.svg', 'house.svg', 'icons.json'])
  expect(strFromU8(files['edge.svg'])).toBe(svg)

  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByRole('radio', { name: '已标记' }).check()
  await page.getByRole('button', { name: '重试准备' }).click()
  await expect(button).toBeEnabled({ timeout: 30_000 })
  const retry = await download(page, '下载字体 ZIP', info.outputPath('retry.zip'))
  for (const ext of formats) expect(retry['fonts/icons.' + ext]?.length).toBeGreaterThan(0)
  expect(downloads).toHaveLength(2)
})
