import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

function file(name: string, content: string) {
  return { name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(content) }
}

async function select(page: Page, ...files: ReturnType<typeof file>[]) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles(files)
  return dialog
}

const ring = '<circle cx="12" cy="12" r="9" stroke="#e44" stroke-width="2" fill="none"/>'
const square = '<rect width="24" height="24"/>'

test('拆分具名图标，纯定义容器不入库，外层图形单独判断', async ({ page }) => {
  await page.goto('/')
  const symbols = '<defs><symbol id="ring" viewBox="0 0 24 24">' + ring +
    '</symbol><symbol id="square" viewBox="0 0 24 24">' + square + '</symbol></defs>'
  const dialog = await select(page, file('sheet', '<svg>' + symbols + '</svg>'))
  await expect(dialog.getByRole('listitem')).toHaveCount(2)
  await expect(dialog.getByRole('status')).toContainText('新增 2 枚，替换 0 枚，跳过 0 项')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await page.getByRole('button', { name: '导入 SVG' }).click()
  await dialog.getByLabel('SVG 源码').fill('<svg viewBox="0 0 24 24">' + symbols + ring + '</svg>')
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('5 枚图标')).toBeVisible()
  for (const name of ['ring', 'square', 'ring1', 'square1', 'icon']) {
    await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    const src = await page.getByRole('region', { name: '图标详情' }).getByRole('img').getAttribute('src')
    const svg = decodeURIComponent(src!)
    expect(svg).toContain('viewBox="0 0 24 24"')
    expect(svg).not.toContain('<symbol')
    expect(svg).toContain(name.startsWith('square') ? '<rect' : 'stroke-width="2"')
  }
})

async function copy(page: Page, name: string) {
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await details.getByRole('button', { name: '复制 SVG' }).click()
  await expect(details.getByText('已复制')).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}

test('复制拆分后的渐变、裁剪、蒙版和复用图形，单独打开和内联都不串图，再导入保持原文', async ({ page }, info) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const sheet = (color: string, name: string) => file('sheet-' + name, `<svg xmlns:xlink="http://www.w3.org/1999/xlink">
    <defs>
      <linearGradient id="base"><stop offset="0%" stop-color="${color}"/><stop offset="100%" stop-color="#fff"/></linearGradient>
      <linearGradient id="paint" xlink:href="#base"/>
      <clipPath id="cut"><rect width="24" height="18"/></clipPath>
      <mask id="mask"><rect width="18" height="24" fill="white"/></mask>
      <g id="tile"><rect width="24" height="24" style="fill:url('#paint')"/></g>
      <circle id="unused" r="2"/>
    </defs>
    <symbol id="${name}" viewBox="0 0 24 24">
      <g mask="url(#mask)" clip-path="url(#cut)"><use href="#tile"/></g>
    </symbol></svg>`)
  const dialog = await select(page, sheet('#f00', 'red'), sheet('#00f', 'blue'))
  await expect(dialog.getByRole('status')).toContainText('新增 2 枚')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  const red = await copy(page, 'red')
  const blue = await copy(page, 'blue')
  for (const svg of [red, blue]) {
    expect(svg).not.toMatch(/<circle|#paint|style=|<style/)
    expect(svg).toContain('<linearGradient')
  }
  const inline = info.outputPath('inline.html')
  await writeFile(inline, '<!doctype html><style>body{margin:0}svg{width:96px;height:96px}</style>' + red + blue)
  const sample = await page.context().newPage()
  await sample.setViewportSize({ width: 96, height: 96 })
  async function colors(index: number, path: string) {
    const png = await sample.locator('svg').nth(index).screenshot({ path })
    return page.evaluate(async source => {
      const image = new Image()
      image.src = source
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return [[0, 0], [48, 48], [80, 48], [48, 80]].map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
    }, 'data:image/png;base64,' + png.toString('base64'))
  }
  const images: number[][][] = []
  for (const [name, svg] of [['red', red], ['blue', blue]]) {
    const path = info.outputPath(name + '.svg')
    await writeFile(path, svg)
    await sample.goto(pathToFileURL(path).href)
    images.push(await colors(0, path + '.png'))
  }
  for (const [index, pixels] of images.entries()) {
    expect(pixels[0][2 * index]).toBe(255)
    expect(pixels[0][1]).toBeLessThan(5)
    expect(pixels[1][1]).toBeCloseTo(129, -1)
    expect(pixels[2]).toEqual([255, 255, 255, 255])
    expect(pixels[3]).toEqual([255, 255, 255, 255])
  }
  await sample.setViewportSize({ width: 192, height: 96 })
  await sample.goto(pathToFileURL(inline).href)
  for (const [index, image] of images.entries()) {
    const shown = await colors(index, inline + index + '.png')
    // Edge 的渐变抖动随像素位置变化。
    for (const [i, channel] of shown.flat().entries()) expect(Math.abs(channel - image.flat()[i])).toBeLessThanOrEqual(1)
  }
  await sample.close()
  await page.bringToFront()
  await select(page, file('copy', red))
  await dialog.getByRole('button', { name: '确认入库' }).click()
  expect(await copy(page, 'copy')).toBe(red)
})

test('跳过不可拆分、无法解析和超限的引用，其他图标照常采用', async ({ page }) => {
  await page.goto('/')
  const many = '<defs><g id="many">' + ring.repeat(100) + '</g></defs>' + '<use href="#many"/>'.repeat(50)
  // 源文恰好 4096 个元素，重建渐变所在的 defs 后超限，不能留下恢复时无法通过检查的图标。
  const boundary = '<linearGradient id="ink"><stop stop-color="red"/></linearGradient>' +
    '<rect width="24" height="24" fill="url(#ink)"/>' + '<g/>'.repeat(4092)
  const uncertain = '<symbol id="pair">' + ring + '</symbol><symbol id="pair">' + square + '</symbol>'
  const partlyValid = '<symbol id="bad"><use href="#missing"/></symbol><symbol id="good">' + square + '</symbol>'
  const dialog = await select(page,
    file('ambiguous', '<svg>' + uncertain + '</svg>'),
    file('cycle', '<svg><defs><g id="loop"><use href="#loop"/></g></defs><use href="#loop"/></svg>'),
    file('budget', '<svg>' + many + '</svg>'),
    file('boundary', '<svg>' + boundary + '</svg>'),
    file('mixed', '<svg viewBox="0 0 24 24">' + partlyValid + '</svg>'),
    file('ring', '<svg viewBox="0 0 24 24">' + ring + '</svg>'),
  )
  const row = (label: string) => dialog.getByRole('listitem').filter({ hasText: label })
  await expect(row('ambiguous')).toContainText(/跳过.*拆分.*请/)
  await expect(row('cycle')).toContainText(/跳过.*引用.*请/)
  await expect(row('budget')).toContainText(/跳过.*超限.*请/)
  await expect(row('boundary')).toContainText(/跳过.*元素.*请/)
  await expect(row('bad')).toContainText(/跳过.*引用.*请/)
  await expect(dialog.getByRole('status')).toContainText('新增 2 枚，替换 0 枚，跳过 5 项')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('2 枚图标')).toBeVisible()
  await page.getByRole('button', { name: '查看 good' }).click()
  await expect(page.getByText('U+F001')).toBeVisible()
})

test('保留文字、样式和字体说明，内联时不影响宿主页面', async ({ page }, info) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const source = `<svg viewBox="0 0 48 24">
    <style>.label { fill: #d42; font-size: 18px; font-family: Arial, sans-serif; }</style>
    <text class="label" x="1" y="19">A&amp;<tspan fill="#246">B</tspan></text>
  </svg>`
  const dialog = await select(page, file('letter', source), file('empty', '<svg><g/></svg>'))
  const row = dialog.getByRole('listitem').filter({ hasText: 'letter.svg' })
  await expect(row).toContainText(/字体.*轮廓/)
  await expect(row).toContainText('新增 letter')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const svg = await copy(page, 'letter')
  expect(svg).not.toMatch(/<style|class=/)
  const sample = await page.context().newPage()
  const path = info.outputPath('letter.html')
  await writeFile(path, '<!doctype html><p class="label">外层文字</p>' + svg)
  await sample.goto(pathToFileURL(path).href)
  await expect(sample.locator('p')).toHaveCSS('font-size', '16px')
  await expect(sample.locator('text')).toHaveText('A&B')
  await expect(sample.locator('text')).toHaveCSS('font-size', '18px')
  await expect(sample.locator('text')).toHaveCSS('fill', 'rgb(221, 68, 34)')
  await expect(sample.locator('tspan')).toHaveCSS('fill', 'rgb(34, 68, 102)')
})

test('外部徽标移除后先看安全预览，跳过或取消保留原图，确认才按名称替换', async ({ page }, info) => {
  const requests: string[] = []
  await page.context().route('https://assets.invalid/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const original = file('home', '<svg viewBox="0 0 24 24">' + ring + '</svg>')
  const dialog = await select(page, original)
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  await confirm.click()
  const before = await copy(page, 'home')
  const badge = '<image href="https://assets.invalid/badge.svg" width="6" height="6"/>'
  const changed = file('home', '<svg viewBox="0 0 24 24">' + square + badge + '</svg>')
  const match = dialog.getByRole('checkbox', { name: '按名称匹配替换' })
  const adopt = dialog.getByRole('checkbox', { name: /采用.*home/ })
  await select(page, changed)
  await match.check()
  await expect(dialog).toContainText(/外部图片.*缺失/)
  await expect(confirm).toBeDisabled()
  await expect(adopt).not.toBeChecked()
  const preview = decodeURIComponent((await dialog.getByRole('img', { name: '导入预览' }).getAttribute('src'))!)
  expect(preview).toContain('<rect')
  expect(preview).not.toMatch(/image href|assets.invalid/)
  await adopt.check()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByText('1 枚图标')).toBeVisible()
  await select(page, changed, file('mail', '<svg>' + ring + '</svg>'), file('badge', '<svg>' + badge + '</svg>'))
  await match.check()
  await expect(dialog.getByRole('listitem').filter({ hasText: 'badge.svg' })).toContainText(/跳过.*引用/)
  await expect(dialog.getByRole('listitem').filter({ hasText: 'home.svg' })).toContainText(/待确认.*外部图片/)
  await expect(adopt).not.toBeChecked()
  await confirm.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  expect(await copy(page, 'home')).toBe(before)
  await page.getByRole('button', { name: '查看 mail' }).click()
  await expect(page.getByText('U+F002')).toBeVisible()
  await select(page, changed)
  await match.check()
  await adopt.check()
  await expect(dialog.getByRole('status')).toContainText('替换 home')
  await confirm.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  const after = await copy(page, 'home')
  await expect(page.getByText('U+F001')).toBeVisible()
  expect(after).toContain('<rect')
  expect(after).not.toMatch(/<image|assets.invalid|<circle/)
  const sample = await page.context().newPage()
  const path = info.outputPath('home.svg')
  await writeFile(path, after)
  await sample.goto(pathToFileURL(path).href)
  await expect(sample.locator('rect')).toBeVisible()
  expect(requests).toEqual([])
})

test('隐藏的定义容器可拆出独立图标，图内引用另一枚 symbol 的变换在复制后保留', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const source = `<svg width="0" height="0" aria-hidden="true" style="position:absolute;overflow:hidden">
    <defs>
      <symbol id="dot" viewBox="0 0 24 24"><title>圆点</title><circle cx="4" cy="4" r="3" fill="red"/></symbol>
      <symbol id="offset" viewBox="0 0 24 24"><use href="#dot" transform="translate(8,8)"/></symbol>
    </defs></svg>`
  const dialog = await select(page, file('dots', source))
  await expect(dialog.getByRole('status')).toContainText('新增 2 枚')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const svg = await copy(page, 'offset')
  expect(svg).not.toMatch(/position|<symbol|#dot|aria-hidden/)
  await select(page, file('offset-copy', svg))
  await dialog.getByRole('button', { name: '确认入库' }).click()
  expect(await copy(page, 'offset-copy')).toBe(svg)
  const center = await page.getByRole('region', { name: '图标详情' }).getByRole('img').evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(image, 0, 0, 24, 24)
    return Array.from(ctx.getImageData(12, 12, 1, 1).data)
  })
  expect(center).toEqual([255, 0, 0, 255])
})
