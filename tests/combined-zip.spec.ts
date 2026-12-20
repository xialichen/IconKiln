import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

async function add(page: Page, names: string[]) {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  await page.getByLabel('选择文件').setInputFiles(names.map((name, index) => ({
    name: name + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${index + 3}"/></svg>`),
  })))
  await page.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

async function prepare(page: Page) {
  await page.getByRole('button', { name: '图标字体', exact: true }).click()
  await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 30_000 })
}

async function download(page: Page, name: string, folder: string) {
  const zip = test.info().outputPath(folder + '.zip')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name, exact: true }).click()
  await (await pending).saveAs(zip)
  return unzipSync(await readFile(zip))
}

async function demo(page: Page, files: Record<string, Uint8Array>, folder: string) {
  const path = (...parts: string[]) => test.info().outputPath(folder, ...parts)
  const prefix = files['font/demo.html'] ? 'font/' : ''
  await mkdir(path(prefix + 'fonts'), { recursive: true })
  if (prefix) await mkdir(path('svg'), { recursive: true })
  for (const [file, data] of Object.entries(files)) await writeFile(path(file), data)
  const tab = await page.context().newPage()
  await tab.goto(pathToFileURL(path(prefix + 'demo.html')).href)
  return tab
}

test('默认用通用类和字符，开启逐图标类后本机示例按新名称显示原码位', async ({ page }) => {
  test.setTimeout(90_000)
  await add(page, ['home'])
  await prepare(page)
  const classes = page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' })
  await expect(classes).not.toBeChecked()
  const original = await download(page, '下载字体 ZIP', 'generic')
  for (const file of ['demo.html', 'style.css']) expect(strFromU8(original[file])).not.toContain('icon-home')
  expect(strFromU8(original['demo.html'])).toContain('class="icon">&#xF001;')
  await classes.check()
  const first = await download(page, '下载字体 ZIP', 'enabled')
  expect(strFromU8(first['style.css'])).toContain('.icon-home')
  await page.getByRole('button', { name: '改名', exact: true }).click()
  await page.getByLabel('图标名称').fill('新 house')
  await page.getByLabel('图标名称').press('Enter')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await prepare(page)
  await expect(classes).toBeChecked()
  const renamed = await download(page, '下载字体 ZIP', 'renamed')
  for (const file of ['demo.html', 'style.css']) expect(strFromU8(renamed[file])).not.toContain('icon-home')
  const tab = await demo(page, renamed, 'renamed')
  await expect(tab.locator('code')).toContainText('icon-新-house')
  const sample = tab.locator('.icon-新-house')
  await expect(sample).toBeVisible()
  expect(await sample.evaluate(node => {
    const style = getComputedStyle(node, '::before')
    return [style.fontFamily, style.content]
  })).toEqual(['IconKiln', '"\uf001"'])
  await tab.close()
})

test('逐图标类冲突仅拦截字体，切换范围或关闭选项可继续下载', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 816, height: 740 })
  await add(page, ['user name', 'user-name'])
  await page.getByRole('button', { name: '生成图标' }).click()
  await prepare(page)
  const classes = page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' })
  const font = page.getByRole('button', { name: '下载字体 ZIP' })
  await classes.check()
  await expect(page.getByRole('alert')).toContainText(/冲突.*user name.*user-name.*\.icon-user-name/)
  await expect(font).toBeDisabled()
  await expect(page.getByRole('button', { name: '下载组合包' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '导出 SVG ZIP' })).toBeEnabled()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByRole('checkbox', { name: '选中 user-name' }).check()
  await page.getByRole('radio', { name: '当前选中' }).check()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(font).toBeEnabled()
  await page.getByRole('radio', { name: '全部' }).check()
  await expect(font).toBeDisabled()
  await classes.uncheck()
  await expect(font).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

const formats = ['ttf', 'otf', 'woff', 'woff2']

async function glyphs(tab: Page, ext: string) {
  return tab.evaluate(async format => {
    const face = new FontFace('only-' + format, 'url("./fonts/icons.' + format + '")')
    document.fonts.add(await face.load())
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = '100px only-' + format
    return Array.from(document.querySelectorAll('.icon'), node => {
      const character = getComputedStyle(node, '::before').content.slice(1, -1)
      ctx.clearRect(0, 0, 100, 100)
      ctx.fillText(character, 0, 85)
      return [character.codePointAt(0), ...[50, 64, 69].map(x => ctx.getImageData(x, 50, 1, 1).data[3] > 127)]
    })
  }, ext)
}

test('四种范围单独导出与组合包成员一致，大小写、SVG 码位后缀和四种字体映射稳定', async ({ page }, info) => {
  test.setTimeout(90_000)
  await add(page, ['search', 'Search', 'mail'])
  await page.getByRole('button', { name: '标记 Search', exact: true }).click()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel('文件名前缀').fill('ui-')
  await page.getByRole('checkbox', { name: /码位后缀/ }).check()
  await prepare(page)
  await page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' }).check()
  const combined = page.getByRole('button', { name: '下载组合包' })
  await expect(combined).toBeEnabled()
  await page.screenshot({ path: info.outputPath('panel.png') })

  const entries = [
    { name: 'search', codepoint: 0xf001, file: 'ui-search-U0xF001.svg' },
    { name: 'Search', codepoint: 0xf002, file: 'ui-Search-U0xF002.svg' },
    { name: 'mail', codepoint: 0xf003, file: 'ui-mail-U0xF003.svg' },
  ]
  const pixels = [[0xf001, true, false, false], [0xf002, true, true, false], [0xf003, true, true, true]]
  for (const [scope, indices] of [['全部', [0, 1, 2]], ['当前选中', [0, 1]], ['已标记', [1]], ['未标记', [0, 2]]] as const) {
    await page.getByRole('radio', { name: scope }).check()
    if (scope === '当前选中') {
      await expect(combined).toBeDisabled()
      for (const name of ['Search', 'search']) await page.getByRole('checkbox', { name: '选中 ' + name, exact: true }).check()
    }
    const svg = await download(page, '导出 SVG ZIP', scope + '-svg')
    const font = await download(page, '下载字体 ZIP', scope + '-font')
    const zip = await download(page, '下载组合包（SVG + 字体）', scope)
    const expected = indices.map(i => ({ ...entries[i], svg: strFromU8(svg[entries[i].file]) }))
    const fontFiles = ['style.css', 'demo.html', ...formats.map(ext => 'fonts/icons.' + ext)]
    expect(Object.keys(zip).sort()).toEqual([
      'icons.json', ...expected.map(({ file }) => 'svg/' + file), ...fontFiles.map(file => 'font/' + file),
    ].sort())
    expect(JSON.parse(strFromU8(svg['icons.json'])).icons).toEqual(expected)
    expect(JSON.parse(strFromU8(font['icons.json'])).icons).toEqual(expected.map(({ file, ...icon }) => icon))
    expect(JSON.parse(strFromU8(zip['icons.json']))).toEqual({
      kind: 'iconkiln.icons', version: 1, icons: expected.map(icon => ({ ...icon, file: 'svg/' + icon.file })),
    })
    for (const { file } of expected) expect(zip['svg/' + file]).toEqual(svg[file])
    for (const file of fontFiles) expect(zip['font/' + file]).toEqual(font[file])
    const tab = await demo(page, zip, scope)
    await expect(tab.locator('code')).toHaveText(expected.map(({ name }) => '<span class="icon icon-' + name + '"></span>'))
    for (const ext of formats) expect(await glyphs(tab, ext), ext).toEqual(indices.map(i => pixels[i]))
    await tab.close()
  }
})

test('准备失败可单独交付 SVG，重试后组合包全部字体失败仍自动交付 SVG 和随包 JSON', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.context().route(/fonttools.*\.whl$/, route => route.abort(), { times: 1 })
  await add(page, ['home'])
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill('<svg viewBox="0 0 20 20"><rect width="4096" height="4096"/></svg>')
  await dialog.getByLabel('图标名称').fill('edge')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '图标字体', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('字体工具准备失败', { timeout: 30_000 })
  const svg = await download(page, '导出 SVG ZIP', 'standalone')
  await page.getByRole('button', { name: '重试准备' }).click()
  const combined = page.getByRole('button', { name: '下载组合包' })
  await expect(combined).toBeEnabled({ timeout: 30_000 })
  const pending = page.waitForEvent('download')
  await combined.click()
  await expect(page.getByRole('alert')).toContainText(/全部字体生成失败.*SVG.*随包 JSON/)
  await (await pending).saveAs(info.outputPath('fallback.zip'))
  const zip = unzipSync(await readFile(info.outputPath('fallback.zip')))
  expect(Object.keys(zip).sort()).toEqual(['icons.json', 'svg/edge.svg', 'svg/home.svg'])
  expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
    { name: 'home', file: 'svg/home.svg', codepoint: 0xf001, svg: strFromU8(svg['home.svg']) },
    { name: 'edge', file: 'svg/edge.svg', codepoint: 0xf002, svg: strFromU8(svg['edge.svg']) },
  ])
  for (const file of ['home.svg', 'edge.svg']) expect(zip['svg/' + file]).toEqual(svg[file])
  await page.reload()
  expect(await download(page, '导出 SVG ZIP', 'reopen')).toEqual(svg)
})

test('组合包缺少 WOFF2 时保留 SVG 和可用字体，本机示例不引用缺失文件', async ({ page }, info) => {
  test.setTimeout(60_000)
  await page.context().route(/brotli.*\.whl$/, route => route.abort(), { times: 1 })
  await page.setViewportSize({ width: 816, height: 740 })
  await add(page, ['home'])
  await page.getByRole('button', { name: '生成图标' }).click()
  await prepare(page)
  await page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' }).check()
  const zip = await download(page, '下载组合包（SVG + 字体）', 'partial')
  await expect(page.getByRole('alert')).toContainText(/WOFF2.*失败.*SVG.*字体/)
  await expect(page.getByText(/TTF、OTF、WOFF/)).not.toContainText('WOFF2')
  expect(Object.keys(zip).sort()).toEqual([
    'font/demo.html', 'font/fonts/icons.otf', 'font/fonts/icons.ttf', 'font/fonts/icons.woff',
    'font/style.css', 'icons.json', 'svg/home.svg',
  ])
  expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
    { name: 'home', file: 'svg/home.svg', codepoint: 0xf001, svg: strFromU8(zip['svg/home.svg']) },
  ])
  for (const file of ['font/style.css', 'font/demo.html']) expect(strFromU8(zip[file])).not.toContain('woff2')
  const tab = await demo(page, zip, 'partial')
  await expect(tab.locator('.icon-home')).toBeVisible()
  expect(await tab.evaluate(async () => (await document.fonts.load('48px IconKiln', '\uf001')).length)).toBe(1)
  await tab.close()
  await page.screenshot({ path: info.outputPath('narrow.png'), fullPage: true })
})

test('项目备份重排后，组合包沿用文件名、类名和码位，点击后的设置变化留给下次导出', async ({ page }, info) => {
  test.setTimeout(90_000)
  await add(page, ['search', 'Search'])
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel(/追加码位后缀/).check()
  await prepare(page)
  const classes = page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' })
  await classes.check()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const backup = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载项目备份' }).click()
  await (await backup).saveAs(info.outputPath('project.json'))
  const data = JSON.parse(await readFile(info.outputPath('project.json'), 'utf8'))
  data.project.order.reverse()
  data.history.nodes[data.history.current].order.reverse()
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'reordered.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await page.getByRole('link', { name: '未命名项目（恢复副本）' }).click()
  await prepare(page)
  await expect(classes).toBeChecked()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载组合包' }).click()
  await classes.uncheck()
  await (await pending).saveAs(info.outputPath('reordered.zip'))
  const zip = unzipSync(await readFile(info.outputPath('reordered.zip')))
  expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
    { name: 'Search', file: 'svg/Search-U0xF002.svg', codepoint: 0xf002, svg: data.icons[1].svg },
    { name: 'search', file: 'svg/search-U0xF001.svg', codepoint: 0xf001, svg: data.icons[0].svg },
  ])
  const tab = await demo(page, zip, 'reordered')
  await expect(tab.locator('.icon-Search')).toBeVisible()
  await expect(tab.locator('.icon-search')).toBeVisible()
  for (const ext of formats) expect(await glyphs(tab, ext)).toEqual([
    [0xf002, true, true, false], [0xf001, true, false, false],
  ])
  await tab.close()
  const next = await download(page, '下载组合包（SVG + 字体）', 'next')
  expect(strFromU8(next['font/style.css'])).not.toContain('.icon-search')
  expect(next['icons.json']).toEqual(zip['icons.json'])
})
