import { isolateClipboard } from './fixtures/clipboard'
import { writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'

const home = '<svg viewBox="0 0 24 24"><path style="fill: #da5016" d="M2 10L12 2L22 10V22H2Z"/></svg>'

async function pixels(preview: Locator) {
  return preview.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0, 24, 24)
    return Array.from(context.getImageData(0, 0, 24, 24).data)
  })
}

test('选择 SVG 文件后先预览，确认入库一次，刷新后图形、名称和字体码位不变', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click({ timeout: 5000 })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles({
    name: 'home.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(home),
  })
  await expect(dialog.getByRole('img', { name: '导入预览' })).toBeVisible()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('1 枚图标')).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '查看 home' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('home')
  await expect(details).toContainText('U+F001')
  const preview = details.getByRole('img')
  const image = await pixels(preview)
  const center = (12 * 24 + 12) * 4
  expect(image.slice(center, center + 4)).toEqual([218, 80, 22, 255])
  expect(image[3]).toBe(0)
  await page.reload()
  await page.getByRole('button', { name: '查看 home' }).click()
  await expect(details).toContainText('U+F001')
  expect(await pixels(preview)).toEqual(image)
})

const sun = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10" fill="#ffc400"/></svg>'

async function paste(page: Page, svg: string, name: string) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill(svg, { timeout: 3000 })
  await dialog.getByLabel('图标名称').fill(name)
  await expect(dialog.getByRole('img', { name: '导入预览' })).toBeVisible()
  return dialog
}

test('粘贴源码可取消，连续确认两枚同名图标后各自保留图形和码位', async ({ page }) => {
  await page.goto('/')
  const dialog = await paste(page, sun, 'sun')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  for (const svg of [sun, home]) {
    await paste(page, svg, 'sun')
    await dialog.getByRole('button', { name: '确认入库' }).click()
  }
  await expect(page.getByText('2 枚图标')).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  for (const [name, code, color] of [
    ['sun', 'U+F001', [255, 196, 0, 255]],
    ['sun1', 'U+F002', [218, 80, 22, 255]],
  ] as const) {
    await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    const details = page.getByRole('region', { name: '图标详情' })
    await expect(details).toContainText(code)
    const center = (12 * 24 + 12) * 4
    expect((await pixels(details.getByRole('img'))).slice(center, center + 4)).toEqual(color)
  }
})

test('跳过空白、损坏和无法安全使用的 SVG，不占码位、不改原图、不请求外部资源', async ({ page }) => {
  const requests: string[] = []
  await page.context().route('https://assets.invalid/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  const dialog = await paste(page, home, 'home')
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  await confirm.click()
  const start = '<svg viewBox="0 0 24 24">'
  const square = '<rect width="24" height="24"/>'
  await page.getByRole('button', { name: '导入 SVG' }).click()
  for (const [contents, reason] of [
    ['<g/>', /空白/],
    ['<g opacity="0">' + square + '</g>', /空白/],
    ['<circle cx="48" cy="48" r="1"/>', /空白/],
    ['<rect width="24" height="24" fill="none"/>', /空白/],
    ['<g>' + square, /结构/],
    [square + '<path d="M2 2H4V6Z L3"/>', /路径/],
    ['<use href="#missing"/>', /引用/],
    ['<rect width="24" height="24" fill="url(#missing)"/>', /引用/],
    ['<image href="https://assets.invalid/external.svg"/>', /引用/],
    ['<g style="fill: url(https://assets.invalid/paint.svg#paint)">' + square + '</g>', /引用/],
    ['<style>body { display:none }</style>' + square, /样式/],
    ['<script/>' + square, /不支持/],
    ['<g onclick="void(0)">' + square + '</g>', /不支持/],
  ] as const) {
    await dialog.getByLabel('SVG 源码').fill(start + contents + '</svg>')
    await expect(dialog.getByRole('alert'), contents).toContainText(reason)
    await expect(confirm).toBeDisabled()
    await expect(dialog.getByRole('img')).toHaveCount(0)
  }
  await dialog.getByLabel('SVG 源码').fill(start + '<g fill="white">' + square + '</g></svg>')
  await dialog.getByLabel('图标名称').fill('white')
  await confirm.click()
  await page.getByRole('button', { name: '查看 white' }).click()
  await expect(page.getByText('U+F002')).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 枚图标')).toBeVisible()
  await page.getByRole('button', { name: '查看 home' }).click()
  await expect(page.getByText('U+F001')).toBeVisible()
  const image = await pixels(page.getByRole('region', { name: '图标详情' }).getByRole('img'))
  const center = (12 * 24 + 12) * 4
  expect(image.slice(center, center + 4)).toEqual([218, 80, 22, 255])
  expect(requests).toEqual([])
})

test('限制输入和绘制开销，超限后可以继续导入', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  for (const [name, contents, reason] of [
    ['large.svg', home + ' '.repeat(1024 * 1024), /大小/],
    ['wide.svg', sun.replace('width="24"', 'width="999999"'), /尺寸/],
    ['deep.svg', '<svg>' + '<g>'.repeat(100) + '</g>'.repeat(100) + '</svg>', /嵌套/],
    ['many.svg', '<svg>' + '<g/>'.repeat(6000) + '</svg>', /元素/],
    ['long.svg', '<svg><path d="M0 0' + 'L2 2'.repeat(40000) + 'Z"/></svg>', /路径/],
  ] as const) {
    await dialog.getByLabel('选择文件').setInputFiles({
      name, mimeType: 'image/svg+xml', buffer: Buffer.from(contents),
    })
    await expect(dialog.getByRole('alert'), name).toContainText(reason)
    await expect(dialog.getByRole('button', { name: '确认入库' })).toBeDisabled()
  }
  await dialog.getByLabel('SVG 源码').fill(sun)
  await dialog.getByLabel('图标名称').fill('sun')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await page.getByRole('button', { name: '查看 sun' }).click()
  await expect(page.getByText('U+F001')).toBeVisible()
})

test('选区工具栏复制库内 SVG，独立文件和隔离页面的渲染与预览一致', async ({ page }, info) => {
  // 详情宽度随视口变化。取整像素布局，便于用相同尺寸的独立页面逐像素比对。
  await page.setViewportSize({ width: 1500, height: 900 })
  await isolateClipboard(page)
  await page.goto('/')
  const dialog = await paste(page, home, 'home')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  const copy = toolbar.getByRole('button', { name: '复制 SVG' })
  await expect(copy).toBeDisabled()
  await page.getByRole('button', { name: '查看 home' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await copy.click({ timeout: 3000 })
  await expect(toolbar.getByText('已复制')).toBeVisible()
  const svg = await page.evaluate(() => navigator.clipboard.readText())
  const standalone = info.outputPath('home.svg')
  const inline = info.outputPath('example.html')
  await writeFile(standalone, svg)
  await writeFile(inline, '<!doctype html><style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>' + svg)
  await page.addStyleTag({ content: 'img { padding:0 !important; border:0 !important; border-radius:0 !important; background:white !important }' })
  const preview = details.getByRole('img')
  const { x, y, width, height } = (await preview.boundingBox())!
  // 工作台的间距随视口变化。按整像素裁出预览，避免截图向外多取一行或一列。
  const expected = await page.screenshot({
    path: info.outputPath('preview.png'),
    clip: { x: Math.round(x), y: Math.round(y), width, height },
  })
  const sample = await page.context().newPage()
  await sample.setViewportSize({ width, height })
  for (const file of [standalone, inline]) {
    await sample.goto(pathToFileURL(file).href)
    const icon = sample.locator('svg')
    await expect(icon).toBeVisible()
    const screenshot = await icon.screenshot({ path: file + '.png' })
    expect(screenshot.equals(expected), file).toBe(true)
  }
})
