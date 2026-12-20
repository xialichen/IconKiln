import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'

const ring = '<svg viewBox="0 0 24 24"><circle id="shape" cx="12" cy="12" r="9" fill="none" stroke="#349" stroke-width="2"/></svg>'
const tile = '<svg viewBox="0 0 24 24"><path id="shape" style="fill:orange" d="M2 2h20v20H2Z"/><rect x="8" y="8" width="8" height="8" fill="#ac1"/></svg>'

async function add(page: Page, name: string, source: string) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill(source)
  await dialog.getByLabel('图标名称').fill(name)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

async function librarySvg(page: Page, name: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await details.getByRole('button', { name: '复制 SVG' }).click()
  await expect(details.getByText('已复制')).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}

test('未连接模型时整库导出，随包 JSON 和独立、并排内联的 SVG 均与库内 SVG 一致', async ({ page }, info) => {
  const requests: string[] = []
  page.context().on('request', request => requests.push(request.url()))
  await page.goto('/')
  await add(page, 'ring', ring)
  await add(page, '瓷砖', tile)
  const icons = [
    { name: 'ring', codepoint: 0xf001, svg: await librarySvg(page, 'ring'), file: 'ring.svg' },
    { name: '瓷砖', codepoint: 0xf002, svg: await librarySvg(page, '瓷砖'), file: '瓷砖.svg' },
  ]
  const button = page.getByRole('button', { name: '导出 SVG ZIP' })
  await expect(button).toBeVisible()
  const pending = page.waitForEvent('download')
  await button.click()
  const download = await pending
  const zip = info.outputPath('icons.zip')
  await download.saveAs(zip)
  const files = unzipSync(await readFile(zip))
  expect(Object.keys(files).sort()).toEqual(['icons.json', 'ring.svg', '瓷砖.svg'])
  const manifest = strFromU8(files['icons.json'])
  expect(JSON.parse(manifest)).toEqual({ kind: 'iconkiln.icons', version: 1, icons })
  await writeFile(info.outputPath('icons.json'), manifest)

  const sample = await page.context().newPage()
  await sample.setViewportSize({ width: 72, height: 72 })
  const inline = info.outputPath('inline.html')
  let html = '<!doctype html><style>body{display:flex;margin:0}svg{width:72px;height:72px}</style>'
  const previews = []
  for (const icon of icons) {
    const svg = strFromU8(files[icon.file])
    expect(svg).toBe(icon.svg)
    const path = info.outputPath(icon.file)
    await writeFile(path, svg)
    await sample.goto(pathToFileURL(path).href)
    previews.push(await sample.locator('svg').screenshot({ path: path + '.png' }))
    html += svg
  }
  await writeFile(inline, html)
  await sample.setViewportSize({ width: 144, height: 72 })
  await sample.goto(pathToFileURL(inline).href)
  for (const [index, preview] of previews.entries()) {
    const image = await sample.locator('svg').nth(index).screenshot()
    expect(image.equals(preview), icons[index].name).toBe(true)
  }
  await sample.screenshot({ path: info.outputPath('inline.png') })
  await sample.close()
  await page.reload()
  for (const icon of icons) {
    expect(await librarySvg(page, icon.name)).toBe(icon.svg)
    await expect(page.getByText('U+' + icon.codepoint.toString(16).toUpperCase())).toBeVisible()
  }
  expect(requests.filter(url => /pyodide|canvaskit|fonttools|\.wasm|\.whl/i.test(url))).toEqual([])
})

test('空库说明导出前需要先入库，不下载空包', async ({ page }) => {
  await page.goto('/')
  const button = page.getByRole('button', { name: '导出 SVG ZIP' })
  await expect(button).toBeDisabled()
  await expect(page.getByText(/先.*入库.*再导出/)).toBeVisible()
})

test('路径分隔符、系统保留名和过长名称只影响文件名，随包 JSON 保留图标名称', async ({ page }, info) => {
  await page.goto('/')
  const names = ['../icon', 'C:\\test', 'CON.txt', 'Lpt²', '木'.repeat(100)]
  for (const name of names) await add(page, name, ring)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 SVG ZIP' }).click()
  const zip = info.outputPath('safe.zip')
  await (await pending).saveAs(zip)
  const files = unzipSync(await readFile(zip))
  const icons: { name: string; file: string }[] = JSON.parse(strFromU8(files['icons.json'])).icons
  expect(icons.map(icon => icon.name)).toEqual(names)
  expect(icons.slice(0, 4).map(icon => icon.file)).toEqual(['_icon.svg', 'C__test.svg', '_CON.txt.svg', '_Lpt².svg'])
  expect(Object.keys(files).sort()).toEqual(['icons.json', ...icons.map(icon => icon.file)].sort())
  for (const { file } of icons) {
    expect(Buffer.byteLength(file)).toBeLessThanOrEqual(255)
    await writeFile(info.outputPath(file), files[file], { flag: 'wx' })
  }
})

test('两个名称对应相同文件名时列出冲突，阻止其中一个 SVG 被覆盖', async ({ page }) => {
  await page.goto('/')
  await add(page, 'days/sun', ring)
  await add(page, 'days:sun', tile)
  const button = page.getByRole('button', { name: '导出 SVG ZIP' })
  await expect(button).toBeDisabled()
  const warning = page.getByRole('alert')
  await expect(warning).toContainText('days/sun')
  await expect(warning).toContainText('days:sun')
  await expect(warning).toContainText('days_sun.svg')
  await expect(warning).toContainText('改名')
})

test('打包资源加载失败可重试，重试后继续入库不改变已开始的交付', async ({ page }, info) => {
  await page.goto('/')
  await add(page, 'ring', ring)
  const button = page.getByRole('button', { name: '导出 SVG ZIP' })
  await page.context().route(/\.js$/, route => route.abort(), { times: 1 })
  await button.click()
  await expect(page.getByRole('alert')).toContainText(/打包失败.*重试/)
  const svg = await librarySvg(page, 'ring')

  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  await page.context().route(/\.js$/, async route => {
    await paused
    await route.continue()
  }, { times: 1 })
  const pending = page.waitForEvent('download')
  await button.click()
  try {
    await expect(page.getByRole('button', { name: /正在打包 1 枚/ })).toBeDisabled()
    await add(page, 'tile', tile)
    await expect(page.getByText('2 枚图标')).toBeVisible()
  } finally {
    resume()
  }
  const zip = info.outputPath('before-edit.zip')
  await (await pending).saveAs(zip)
  const files = unzipSync(await readFile(zip))
  expect(Object.keys(files).sort()).toEqual(['icons.json', 'ring.svg'])
  expect(JSON.parse(strFromU8(files['icons.json'])).icons).toEqual([
    { name: 'ring', file: 'ring.svg', codepoint: 0xf001, svg },
  ])
  await expect(button).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
