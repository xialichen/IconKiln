import { readFile } from 'node:fs/promises'
import type { BackupFile } from '../src/projects/backup'
import { checkDelivery, openExport } from './fixtures/delivery'
import { expect, test, type Page } from '@playwright/test'
import { isolateClipboard } from './fixtures/clipboard'
import { addTag, setNote } from './fixtures/iconMetadata'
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

test('文件中的跨行文字使用 CRLF 时，编辑后改回原文直接退出，库内换行保持不变', async ({ page }) => {
  await isolateClipboard(page)
  await page.goto('/')
  await button(page, '导入 SVG').click()
  const svg = '<svg viewBox="0 0 64 64"><text x="8" y="20">A\r\nB</text></svg>'
  await page.getByLabel('选择文件').setInputFiles({
    name: 'lines.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await button(page, '确认入库').click()
  await button(page, '查看 lines').dblclick()
  const source = page.getByRole('textbox', { name: 'SVG 源码' })
  await expect(source).toHaveValue(/A\nB/)
  await source.press('End')
  await source.press('x')
  await source.press('Backspace')
  await source.press('Escape')
  await expect(page.getByRole('dialog', { name: /编辑.*lines/ })).toBeHidden()
  await button(page, '复制 SVG').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('A\r\nB')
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

test('另一页已换图，即使未触发切页检查，也不能确认旧稿覆盖更新', async ({ page }) => {
  const { editor, source, replace } = await openEditor(page)
  const draft = home.replace('black', 'red')
  await source.fill(draft)
  await expect(replace).toBeEnabled()
  const other = await reopen(page)
  await replaceInLibrary(other, home.replace('black', 'blue'))

  await replace.click()
  await expect(editor.getByRole('alert')).toContainText('图形已更新')
  await expect(source).toHaveValue(draft)
  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', 'blue')
  await button(fresh, '查看 home').dblclick()
  await expect(fresh.getByRole('textbox', { name: 'SVG 源码' })).toHaveValue(/stroke="blue"/)
})

async function twoTabs(page: Page, draft: string) {
  await isolateClipboard(page)
  const { source, replace } = await openEditor(page)
  await source.fill(draft)
  // Playwright 默认模拟所有页面同时获得焦点。让 Edge 在切回本页时发出真正的 focus。
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const other = await page.context().newPage()
  await other.goto(page.url())
  await other.bringToFront()
  const editor = page.getByRole('dialog')
  return { editor, replace, source: editor.getByRole('textbox', { name: 'SVG 源码' }), other }
}

async function reopen(page: Page) {
  const fresh = await page.context().newPage()
  await fresh.goto(page.url())
  return fresh
}

async function checkIcon(page: Page, name: string, codepoint: string, stroke: string) {
  await button(page, '查看 ' + name).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText(codepoint)
  const svg = decodeURIComponent((await details.getByRole('img').getAttribute('src'))!)
  expect(svg).toContain('stroke="' + stroke + '"')
}

test('切回源码编辑时跟随另一页的改名和标记，替换只更新同一码位的图形', async ({ page }) => {
  const draft = home.replace('black', 'red')
  const { editor, replace, source, other } = await twoTabs(page, draft)
  await button(other, '查看 home').click()
  await button(other, '改名').click()
  await other.getByLabel('图标名称').fill('house')
  await button(other, '确认改名').click()
  await button(other, '标记 house').click()
  await expect(other.getByText('已保存到本机')).toBeVisible()

  await page.bringToFront()
  await expect(editor).toHaveAccessibleName(/编辑.*house/)
  await expect(source).toHaveValue(draft)
  await replace.click()
  await expect(editor).toBeHidden()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const fresh = await reopen(page)
  await checkIcon(fresh, 'house', 'U+F001', 'red')
  await expect(button(fresh, '标记 house')).toHaveAttribute('aria-pressed', 'true')
})

test('另一页只改标签和备注，源码草稿仍可替换并保留最新整理信息', async ({ page }) => {
  const draft = home.replace('black', 'red')
  const { editor, replace, source, other } = await twoTabs(page, draft)
  await button(other, '查看 home').click()
  await addTag(other, '首页')
  await setNote(other, '导航栏专用')
  await expect(other.getByText('已保存到本机')).toBeVisible()

  await page.bringToFront()
  await expect(source).toHaveValue(draft)
  await replace.click()
  await expect(editor).toBeHidden()
  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', 'red')
  await expect(button(fresh, '移除标签 首页')).toBeVisible()
  await expect(fresh.getByRole('textbox', { name: '备注' })).toHaveValue('导航栏专用')
})

test('两页同时确认替换，只写入一次，另一页保留完整草稿并停止替换', async ({ page }) => {
  const { replace, source } = await openEditor(page)
  const other = await reopen(page)
  await button(other, '查看 home').dblclick()
  const confirmations = [replace, button(other, '确认替换')]
  const drafts = ['red', 'blue'].map(color => '  ' + home.replace('black', color) + '\n')
  await source.fill(drafts[0])
  await other.getByRole('textbox', { name: 'SVG 源码' }).fill(drafts[1])
  await Promise.all(confirmations.map(confirm => expect(confirm).toBeEnabled()))
  await Promise.all(confirmations.map(confirm => confirm.click()))

  const tabs = [page, other]
  await expect.poll(async () => Promise.all(tabs.map(tab =>
    tab.getByRole('dialog').getByRole('alert').isVisible()))).toContain(true)
  const lost = await page.getByRole('dialog').isVisible() ? 0 : 1
  const editor = tabs[lost].getByRole('dialog')
  await expect(editor.getByRole('alert')).toContainText('图形已更新')
  await expect(editor.getByRole('textbox', { name: 'SVG 源码' })).toHaveValue(drafts[lost])
  await expect(confirmations[lost]).not.toBeEnabled()
  await expect(tabs[1 - lost].getByRole('dialog')).toBeHidden()

  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', lost === 0 ? 'blue' : 'red')
  await button(fresh, '撤销').click()
  await checkIcon(fresh, 'home', 'U+F001', 'black')
})

async function replaceInLibrary(page: Page, svg: string) {
  await button(page, '查看 home').click()
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(svg)
  await button(page, '确认替换').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

test('切回后可分别复制未完成的草稿和另一页更新的库内 SVG', async ({ page }) => {
  const draft = '  <svg>\n  <path d="M2\n'
  const { editor, replace, source, other } = await twoTabs(page, draft)
  await replaceInLibrary(other, home.replace('black', 'blue'))
  await button(other, '查看 home').dblclick()
  const saved = await other.getByRole('textbox', { name: 'SVG 源码' }).inputValue()
  expect(saved).toContain('stroke="blue"')

  await page.bringToFront()
  await expect(editor).toContainText('图形已更新')
  await expect(source).toHaveValue(draft)
  await expect(replace).not.toBeEnabled()
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await expect(button(page, '复制草稿')).toBeEnabled()
  await button(page, '复制草稿').click()
  await expect.poll(copied).toBe(draft)
  await editor.getByRole('button', { name: '复制 SVG' }).click()
  await expect.poll(copied).toBe(saved)

  // 剪贴板受限时也能取回完整的两份原文。
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await editor.getByRole('button', { name: '复制 SVG' }).click()
  await expect(editor.getByRole('textbox', { name: '库内 SVG' })).toHaveValue(saved)
  await button(page, '复制草稿').click()
  await expect(source).toBeFocused()
  await expect(source).toHaveValue(draft)
})

test('换入相同 SVG 也阻止旧页替换，另存先检查草稿，再按最新名称和码位入库', async ({ page }) => {
  const draft = home.replace('black', 'red')
  const { editor, replace, source, other } = await twoTabs(page, draft)
  await replaceInLibrary(other, home)
  await page.bringToFront()
  await expect(editor).toContainText('图形已更新')
  await expect(replace).not.toBeEnabled()
  await expect(source).toHaveValue(draft)
  const add = editor.getByRole('button', { name: '另存为新图标' })
  await expect(add).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(add).toBeInViewport({ ratio: 1 })
  await source.fill('<svg')
  await expect(add).toBeDisabled()
  await source.fill(home.replace('</svg>', '<script/></svg>'))
  await expect(editor).toContainText('不支持')
  await expect(add).toBeDisabled()
  await source.fill(draft.replace('</svg>', '<image href="https://assets.invalid/badge.png"/></svg>'))
  await expect(editor.getByRole('checkbox', { name: '采用处理后的图形' })).toBeVisible()
  await expect(add).toBeDisabled()
  await source.fill(draft)
  await expect(add).toBeEnabled()

  // 切回后又有图标入库。另存时必须使用此刻的全库与码位记录。
  await pasteSvg(other, 'home1', home.replace('black', 'blue'))
  await add.click()
  await expect(editor).toBeHidden()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await expect(button(page, '查看 home2')).toHaveAttribute('aria-pressed', 'true')
  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', 'black')
  await checkIcon(fresh, 'home1', 'U+F002', 'blue')
  await checkIcon(fresh, 'home2', 'U+F003', 'red')
})

test('原图标删除后可另存，重建的同名图标不会成为编辑目标', async ({ page }) => {
  const draft = home.replace('black', 'red')
  const { editor, replace, source, other } = await twoTabs(page, draft)
  await button(other, '查看 home').click()
  await button(other, '删除图标').click()
  await expect(other.getByText('已保存到本机')).toBeVisible()
  await page.bringToFront()
  await expect(editor).toContainText('原图标已删除')
  await expect(source).toHaveValue(draft)
  await expect(replace).not.toBeEnabled()
  const add = editor.getByRole('button', { name: '另存为新图标' })
  await expect(add).toBeEnabled()
  const fresh = await reopen(page)
  await expect(fresh.getByText('0 枚图标')).toBeVisible()

  await other.bringToFront()
  await pasteSvg(other, 'home', home.replace('black', 'blue'))
  await page.bringToFront()
  await expect(editor).toContainText('原图标已删除')
  await expect(editor.getByRole('button', { name: '复制 SVG' })).toHaveCount(0)
  await expect(replace).not.toBeEnabled()
  await expect(source).toHaveValue(draft)
  await add.click()
  await expect(editor).toBeHidden()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await fresh.reload()
  await checkIcon(fresh, 'home', 'U+F002', 'blue')
  await checkIcon(fresh, 'home1', 'U+F003', 'red')
})

test('切回后另一页删除整个项目，提交另存时只能取回草稿，项目不会复活', async ({ page }) => {
  const draft = '  ' + home.replace('black', 'red') + '\n'
  const { editor, source, other } = await twoTabs(page, draft)
  await replaceInLibrary(other, home.replace('black', 'blue'))
  await page.bringToFront()
  const add = editor.getByRole('button', { name: '另存为新图标' })
  await expect(add).toBeEnabled()

  await other.goto('/')
  await button(other, '删除项目').click()
  await button(other, '确认删除').click()
  await expect(other.getByText('还没有项目')).toBeVisible()
  await add.click()
  await expect(editor).toContainText(/项目已删除|已删除此项目/)
  await expect(source).toHaveValue(draft)
  await expect(editor.getByRole('button', { name: /另存|确认替换|复制 SVG|加载最新版/ })).toHaveCount(0)
  await button(page, '复制草稿').click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(draft)
  const fresh = await reopen(page)
  await expect(fresh.getByText('还没有项目')).toBeVisible()
})

async function interruptNextWrite(page: Page) {
  // 只中止下一次真实写入，数据从备份和重新打开的工作台核对。
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
}

test('先备份未写入的标记，再加载最新版，仍保留草稿并核对图形版本', async ({ page }) => {
  await page.goto('/')
  await pasteSvg(page, 'home', home)
  const other = await reopen(page)
  await interruptNextWrite(page)
  await button(page, '标记 home').click()
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await button(page, '查看 home').dblclick()
  const editor = page.getByRole('dialog')
  const source = editor.getByRole('textbox', { name: 'SVG 源码' })
  const draft = home.replace('black', 'red')
  await source.fill(draft)
  await expect(button(page, '确认替换')).toBeEnabled()
  await replaceInLibrary(other, home.replace('black', 'blue'))

  await button(page, '确认替换').click()
  await expect(editor).toContainText('版本冲突')
  await expect(source).toHaveValue(draft)
  const file = page.waitForEvent('download')
  await editor.getByRole('button', { name: '下载项目备份' }).click()
  const local: BackupFile = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(local.icons[local.project.order[0]]).toMatchObject({ name: 'home', markSetIds: ['default'] })
  expect(local.icons.every(icon => icon.svg.includes('stroke="black"'))).toBe(true)
  await editor.getByRole('button', { name: '加载最新版' }).click()
  await expect(editor).toContainText('图形已更新')
  await expect(source).toHaveValue(draft)
  await expect(button(page, '确认替换')).not.toBeEnabled()
  await editor.getByRole('button', { name: '另存为新图标' }).click()
  await expect(editor).toBeHidden()
  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', 'blue')
  await expect(button(fresh, '标记 home')).toHaveAttribute('aria-pressed', 'false')
  await checkIcon(fresh, 'home1', 'U+F002', 'red')
})

test('源码写入中断时保留输入，重试提交这份源码并只产生一步历史', async ({ page }) => {
  const { editor, source, replace } = await openEditor(page)
  const draft = home.replace('black', 'red')
  await source.fill(draft)
  await interruptNextWrite(page)
  await replace.click()
  const retry = editor.getByRole('button', { name: '重试保存' })
  await expect(retry).toBeEnabled()
  await expect(source).toHaveValue(draft)
  const fresh = await reopen(page)
  await checkIcon(fresh, 'home', 'U+F001', 'black')
  await retry.click()
  await expect(editor).toBeHidden()
  await fresh.reload()
  await checkIcon(fresh, 'home', 'U+F001', 'red')
  await button(fresh, '撤销').click()
  await checkIcon(fresh, 'home', 'U+F001', 'black')
})
