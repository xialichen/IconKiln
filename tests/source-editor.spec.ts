import { readFile } from 'node:fs/promises'
import type { BackupFile } from '../src/projects/backup'
import { checkDelivery, openExport } from './fixtures/delivery'
import { expect, test, type Page } from '@playwright/test'
import { isolateClipboard } from './fixtures/clipboard'
import { importSvgFiles, pasteSvg } from './fixtures/importSvg'

test.use({ launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } })

const home = '<svg viewBox="0 0 24 24"><path d="M3 10L12 3L21 10V21H3Z" fill="none" stroke="black" stroke-width="2"/></svg>'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function openEditor(page: Page, query?: string) {
  await page.goto('/')
  await pasteSvg(page, 'home', home)
  if (query) await page.getByRole('searchbox', { name: '搜索图标' }).fill(query)
  await button(page, '查看 home').dblclick()
  const editor = page.getByRole('dialog', { name: /编辑.*home/ })
  const source = editor.getByRole('textbox', { name: 'SVG 源码' })
  await expect(source).toBeFocused()
  return { editor, source, replace: button(page, '确认替换') }
}

test('双击预填库内 SVG，Esc 退出后保留搜索、当前选择和焦点', async ({ page }) => {
  await isolateClipboard(page)
  const { editor, source, replace } = await openEditor(page, 'hom')
  const text = await source.inputValue()
  expect(text).toContain('stroke-width="2"')
  await expect(replace).toBeDisabled()
  await source.press('Escape')
  await expect(editor).toBeHidden()
  const tile = button(page, '查看 home')
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await expect(tile).toBeFocused()
  await expect(page.getByRole('searchbox', { name: '搜索图标' })).toHaveValue('hom')
  await button(page, '复制 SVG').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text)
})

test('首次选中展开详情导致网格重排时，双击仍编辑原位置的图标', async ({ page }) => {
  await importSvgFiles(page, Array.from({ length: 12 }, (_, i) => 'box-' + i))
  const tiles = await page.getByRole('button', { name: /^查看 box-/ }).all()
  const bounds = await Promise.all(tiles.map(tile => tile.boundingBox()))
  const end = bounds.findLastIndex(rect => rect?.y === bounds[0]?.y)
  const { x, y, width, height } = bounds[end]!
  await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: 70 })
  const editor = page.getByRole('dialog', { name: new RegExp('编辑.*box-' + end + '」') })
  await expect(editor).toBeVisible()
  await button(page, '关闭').click()
  await expect(tiles[end]).toHaveAttribute('aria-pressed', 'true')
})

test('修改描边后并排对照原图与最新预览', async ({ page }) => {
  const { editor, source, replace } = await openEditor(page)
  const original = editor.getByRole('img', { name: '原图' })
  const preview = editor.getByRole('img', { name: '替换预览' })
  const draft = (await source.inputValue()).replace('stroke-width="2"', 'stroke-width="1.5"')
  await source.fill(draft)
  await expect(preview).toBeVisible()
  await expect(replace).toBeEnabled()
  expect(decodeURIComponent((await original.getAttribute('src'))!)).toContain('stroke-width="2"')
  expect(decodeURIComponent((await preview.getAttribute('src'))!)).toContain('stroke-width="1.5"')
  const first = (await original.boundingBox())!
  const second = (await preview.boundingBox())!
  expect(second.x).toBeGreaterThan(first.x + first.width)
  expect(second.y).toBeCloseTo(first.y)
})

test('快速交替输入时立即撤掉旧预览，无效、空白与不安全内容不能替换', async ({ page }) => {
  const { editor, source, replace } = await openEditor(page)
  const preview = editor.getByRole('img', { name: '替换预览' })
  const valid = home.replace('stroke-width="2"', 'stroke-width="1"')
  await source.fill(valid)
  await expect(replace).toBeEnabled()
  for (const [input, reason] of [
    ['<svg viewBox="0 0 24 24"><path', /结构/],
    ['<svg><path d="L0"/></svg>', /路径/],
    ['<svg><g/></svg>', /空白/],
    ['   ', /输入.*SVG/],
    ['', /输入.*SVG/],
    [home.replace('</svg>', '<script/></svg>'), /不支持/],
  ] as const) {
    await source.fill(input)
    expect(await replace.isDisabled()).toBe(true)
    expect(await preview.isVisible()).toBe(false)
    await expect(editor.getByRole('alert')).toContainText(reason)
    await expect(replace).toBeDisabled()
    await expect(preview).toBeHidden()
    await source.fill(valid)
  }
  await expect(replace).toBeEnabled()
  await expect(preview).toBeVisible()
})

test('含图片引用时只预览处理后的图形，改稿需要重新确认损失', async ({ page }) => {
  const requests: string[] = []
  await page.route('https://assets.invalid/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  const { editor, source, replace } = await openEditor(page)
  const badge = '<image href="https://assets.invalid/badge.png" width="4" height="4"/>'
  const draft = home.replace('</svg>', badge + '</svg>')
  const review = editor.getByRole('checkbox', { name: /采用.*处理后的图形/ })
  await source.fill(draft)
  await expect(editor).toContainText(/移除.*图片.*缺失/)
  const preview = editor.getByRole('img', { name: '替换预览' })
  expect(decodeURIComponent((await preview.getAttribute('src'))!)).not.toContain('assets.invalid')
  await expect(replace).toBeDisabled()
  await review.check()
  await expect(replace).toBeEnabled()
  await source.fill(draft.replace('black', 'red'))
  await expect(review).toBeVisible()
  await expect(review).not.toBeChecked()
  await expect(replace).toBeDisabled()
  await expect(source).toHaveValue(/assets.invalid/)
  expect(requests).toEqual([])
})

async function backup(list: Page, project: string): Promise<BackupFile> {
  const row = list.getByRole('row').filter({ has: list.getByRole('link', { name: project, exact: true }) })
  const download = list.waitForEvent('download')
  await row.getByRole('button', { name: '下载项目备份' }).click()
  return JSON.parse(await readFile(await (await download).path(), 'utf8'))
}

test('确认前备份和交付只有原图，确认后仅更新图形，保留整理信息并可一步撤销', async ({ page, context }) => {
  await page.goto('/')
  await pasteSvg(page, 'home', home)
  await button(page, '标记 home').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const before = await backup(page, '未命名项目')
  before.project.name = '官网'
  before.project.sourceId = crypto.randomUUID()
  const original = before.icons[before.project.order[0]]
  original.tags = ['首页']
  original.note = '交付时用细描边'
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'site.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(before)),
  })
  await page.getByRole('link', { name: '官网' }).click()

  const tile = button(page, '查看 home')
  await tile.dblclick()
  const draft = original.svg.replace('stroke-width="2"', 'stroke-width="1.5"')
  const source = page.getByRole('textbox', { name: 'SVG 源码' })
  await source.fill(draft)
  const replace = button(page, '确认替换')
  await expect(replace).toBeEnabled()
  const other = await context.newPage()
  await other.goto(page.url())
  await openExport(other)
  const download = other.waitForEvent('download')
  await button(other, '导出 SVG ZIP').click()
  const path = test.info().outputPath('site.zip')
  await (await download).saveAs(path)
  await checkDelivery(other, path, [original], 'svg')
  await other.getByRole('link', { name: '项目列表' }).click()
  expect(await backup(other, '官网')).toEqual(before)

  await replace.click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await other.reload()
  const after = await backup(other, '官网')
  expect(after.history.nodes).toHaveLength(before.history.nodes.length + 1)
  expect(after.icons[after.project.order[0]]).toEqual({ ...original, svg: draft })
  await page.reload()
  await tile.dblclick()
  await expect(source).toHaveValue(draft)
  await button(page, '取消').click()
  await button(page, '撤销').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await tile.dblclick()
  await expect(source).toHaveValue(original.svg)
})

test('取消、关闭和 Esc 按原文判断，默认继续编辑，放弃才丢弃无效草稿', async ({ page }) => {
  const { editor, source } = await openEditor(page)
  const text = await source.inputValue()
  const tile = button(page, '查看 home')
  const leave = [
    () => source.press('Escape'),
    () => button(page, '取消').click(),
    () => button(page, '关闭').click(),
  ]
  for (const exit of leave) {
    await source.fill('<svg')
    await exit()
    await expect(button(page, '继续编辑')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(source).toHaveValue('<svg')
    await source.fill(text)
    await exit()
    await expect(editor).toBeHidden()
    await tile.dblclick()
  }
  await source.fill('  <svg  ')
  await source.press('Escape')
  await button(page, '放弃修改').click()
  await expect(editor).toBeHidden()
  await tile.dblclick()
  await expect(source).toHaveValue(text)
})

test('离页前提醒，取消离开保留输入，离开再后退不恢复草稿', async ({ page }) => {
  const { editor, source } = await openEditor(page)
  const original = await source.inputValue()
  await source.fill('<svg')
  const leaving = page.waitForEvent('dialog', { timeout: 3000 })
  await page.close({ runBeforeUnload: true })
  const warning = await leaving
  expect(warning.type()).toBe('beforeunload')
  await warning.dismiss()
  await expect(source).toHaveValue('<svg')

  page.once('dialog', prompt => prompt.accept())
  await page.goto('/THIRD-PARTY.txt')
  await page.goBack({ waitUntil: 'commit', timeout: 5000 })
  const tile = button(page, '查看 home')
  await expect(tile).toBeVisible()
  await expect(editor).toBeHidden()
  await tile.dblclick()
  await expect(source).toHaveValue(original)
})

test('另一页已换图，旧页手动编辑不能覆盖更新', async ({ page, context }) => {
  const { source, replace } = await openEditor(page)
  await source.fill(home.replace('black', 'red'))
  await expect(replace).toBeEnabled()
  const other = await context.newPage()
  await other.goto(page.url())
  await button(other, '查看 home').click()
  await button(other, '替换图形').click()
  await other.getByLabel('SVG 源码').fill(home.replace('black', 'blue'))
  await button(other, '确认替换').click()
  await expect(other.getByText('已保存到本机')).toBeVisible()

  await replace.click()
  await expect(page.getByRole('alert')).toContainText(/版本冲突|图形已更新/)
  const fresh = await context.newPage()
  await fresh.goto(page.url())
  await button(fresh, '查看 home').dblclick()
  await expect(fresh.getByRole('textbox', { name: 'SVG 源码' })).toHaveValue(/stroke="blue"/)
})
