import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { isolateClipboard } from './fixtures/clipboard'
import { openExport } from './fixtures/delivery'
import { addTag, setNote } from './fixtures/iconMetadata'
import { importSvgFiles, pasteSvg } from './fixtures/importSvg'

function toolbar(page: Page) {
  return page.getByRole('toolbar', { name: '选区' })
}

function quick(page: Page) {
  return toolbar(page).getByRole('button', { name: /快速下载/ })
}

test('空选区禁用快速下载，单选被筛掉的 mail 仍能直接下载并打开 mail.svg', async ({ page }, info) => {
  await importSvgFiles(page, ['home', 'mail'])
  await expect(quick(page)).toBeDisabled()
  await page.getByRole('button', { name: '查看 mail' }).click()
  await page.getByRole('searchbox', { name: '搜索图标' }).fill('home')
  await expect(toolbar(page)).toContainText('匹配 1 · 已选 1')
  const pending = page.waitForEvent('download')
  await quick(page).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('mail.svg')
  const file = info.outputPath('mail.svg')
  await download.saveAs(file)
  const preview = await page.context().newPage()
  await preview.goto(pathToFileURL(file).href)
  await expect(preview.locator('svg > circle')).toBeVisible()
  await expect(preview.locator('svg > circle')).toHaveAttribute('r', '4')
  await preview.close()
})

async function zip(page: Page, button: Locator) {
  await expect(button).toBeEnabled()
  const pending = page.waitForEvent('download')
  await button.click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('icons.zip')
  return unzipSync(await readFile(await download.path()))
}

const arrows = ['arrow-left', 'arrow-right', 'arrow-up', 'arrow-down']

test('快速 ZIP 只含四枚选中箭头，常规包仍按设置交付全部 12 枚和随包 JSON，不增加历史', async ({ page }) => {
  const names = [...arrows, 'home', 'home-outline', 'mail', 'box', 'menu', 'star', 'sun', 'cloud']
  await importSvgFiles(page, names)
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('arrow')
  await toolbar(page).getByRole('button', { name: '选中搜索结果' }).click()
  await search.fill('home | mail')
  const panel = await openExport(page)
  await panel.getByRole('radio', { name: '全部 12' }).check()
  await panel.getByLabel('文件名前缀').fill('ui-')
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 4')

  const selection = await zip(page, quick(page))
  expect(Object.keys(selection).sort()).toEqual(arrows.map(name => name + '.svg').sort())
  await expect(panel.getByRole('radio', { name: '全部 12' })).toBeChecked()
  await expect(panel.getByLabel('文件名前缀')).toHaveValue('ui-')
  const delivery = await zip(page, panel.getByRole('button', { name: '导出 SVG ZIP' }))
  const icons = names.map((name, index) => {
    const file = 'ui-' + name + '.svg'
    const svg = strFromU8(delivery[file])
    expect(svg).toContain('r="' + (index + 3) + '"')
    if (arrows.includes(name)) expect(strFromU8(selection[name + '.svg'])).toBe(svg)
    return { name, codepoint: 0xf001 + index, file, svg }
  })
  expect(Object.keys(delivery).sort()).toEqual([...icons.map(icon => icon.file), 'icons.json'].sort())
  expect(JSON.parse(strFromU8(delivery['icons.json']))).toEqual({ kind: 'iconkiln.icons', version: 1, icons })
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByText('0 枚图标', { exact: true })).toBeVisible()
})

test('两个名称清理后路径相同时，快速下载列出两枚冲突图标并阻止覆盖', async ({ page }) => {
  const ring = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>'
  await page.goto('/')
  await pasteSvg(page, 'days/sun', ring)
  await pasteSvg(page, 'days:sun', ring)
  const first = page.getByRole('button', { name: '查看 days/sun' })
  await first.dragTo(page.getByRole('button', { name: '查看 days:sun' }))
  await expect(quick(page)).toBeDisabled()
  const warning = toolbar(page).getByRole('alert')
  await expect(warning).toContainText(/文件名冲突.*改名/)
  await expect(warning).toContainText('days/sun')
  await expect(warning).toContainText('days:sun')
  await expect(warning).toContainText('days_sun.svg')
  await first.click()
  await expect(warning).toBeHidden()
  const pending = page.waitForEvent('download')
  await quick(page).click()
  expect((await pending).suggestedFilename()).toBe('days_sun.svg')
})

test('仅大小写不同时，快速下载提前提示解压风险，ZIP 保留两枚 SVG', async ({ page }) => {
  await importSvgFiles(page, ['home', 'Home'])
  await page.getByRole('button', { name: '查看 home', exact: true })
    .dragTo(page.getByRole('button', { name: '查看 Home', exact: true }))
  const warning = toolbar(page).getByRole('alert')
  await expect(warning).toContainText(/大小写.*解压/)
  await expect(warning).toContainText('home.svg')
  await expect(warning).toContainText('Home.svg')
  const files = await zip(page, quick(page))
  expect(Object.keys(files).sort()).toEqual(['Home.svg', 'home.svg'])
  expect(strFromU8(files['home.svg'])).toContain('r="3"')
  expect(strFromU8(files['Home.svg'])).toContain('r="4"')
})

test('切到空的后台标记集后，快速下载失败可重试，仍能拿到官网选中的四枚箭头', async ({ page }) => {
  await importSvgFiles(page, [...arrows, 'home', 'mail'])
  const first = page.getByRole('button', { name: '查看 arrow-left' })
  await first.click()
  await addTag(page, '内部标签')
  await setNote(page, '未公开的客户备注')
  await first.dragTo(page.getByRole('button', { name: '查看 arrow-down' }))
  for (const name of ['后台', '官网']) {
    await page.getByRole('button', { name: '新建标记集' }).click()
    await page.getByLabel('标记集名称').fill(name)
    await page.getByRole('button', { name: '创建标记集' }).click()
  }
  await toolbar(page).getByRole('button', { name: '加标记' }).click()
  const panel = await openExport(page)
  await panel.getByRole('radio', { name: '已标记 4' }).check()
  await page.getByRole('searchbox', { name: '搜索图标' }).fill(':marked')
  await panel.getByRole('combobox', { name: '当前标记集' }).selectOption({ label: '后台' })
  await expect(toolbar(page)).toContainText('匹配 0 · 已选 4')
  await expect(panel.getByRole('button', { name: '导出 SVG ZIP' })).toBeDisabled()
  await page.context().route(/\.js$/, route => route.abort(), { times: 1 })
  await quick(page).click()
  const warning = toolbar(page).getByRole('alert')
  await expect(warning).toContainText(/快速下载失败.*重试/)
  const files = await zip(page, quick(page))
  await expect(warning).toBeHidden()
  expect(Object.keys(files).sort()).toEqual(arrows.map(name => name + '.svg').sort())
  for (const file of Object.values(files)) expect(strFromU8(file)).not.toMatch(/官网|后台|markSetIds|内部标签|未公开的客户备注/)
  await expect(panel.getByRole('radio', { name: '已标记 0' })).toBeChecked()
})

test('打包期间显示原选区数量，改选并替换图形不改变本次快速下载', async ({ page }) => {
  await importSvgFiles(page, arrows)
  const left = page.getByRole('button', { name: '查看 arrow-left' })
  const right = page.getByRole('button', { name: '查看 arrow-right' })
  await left.dragTo(page.getByRole('button', { name: '查看 arrow-up' }))
  await page.getByRole('searchbox', { name: '搜索图标' }).fill('right | up | down')
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 3')
  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  await page.context().route(/\.js$/, async route => {
    await paused
    await route.continue()
  }, { times: 1 })
  const pending = page.waitForEvent('download')
  await quick(page).click()
  try {
    await expect(quick(page)).toBeDisabled()
    await right.dblclick()
    await page.getByRole('textbox', { name: 'SVG 源码' }).fill('<svg viewBox="0 0 24 24"><rect width="16" height="8"/></svg>')
    await page.getByRole('button', { name: '确认替换' }).click()
    await expect(toolbar(page)).toContainText('匹配 3 · arrow-right')
    await expect(quick(page)).toHaveAccessibleName(/正在打包 3 枚/)
  } finally {
    resume()
  }
  const files = unzipSync(await readFile(await (await pending).path()))
  expect(Object.keys(files).sort()).toEqual(['arrow-left.svg', 'arrow-right.svg', 'arrow-up.svg'])
  expect(strFromU8(files['arrow-right.svg'])).toContain('r="4"')
  await expect(quick(page)).toBeEnabled()
})

test('复制名称后快速下载只取库内 SVG，保留复制格式和剪贴板内容', async ({ page }) => {
  await isolateClipboard(page)
  await importSvgFiles(page, ['mail'])
  await page.getByRole('button', { name: '查看 mail' }).click()
  await addTag(page, '内部标签')
  await setNote(page, '未公开的客户备注')
  const format = toolbar(page).getByRole('combobox', { name: '复制格式' })
  await expect(format).toBeVisible()
  await format.selectOption({ label: '名称' })
  const copy = toolbar(page).getByRole('button', { name: '复制名称' })
  await copy.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('mail')
  const pending = page.waitForEvent('download')
  await quick(page).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('mail.svg')
  const svg = await readFile(await download.path(), 'utf8')
  expect(svg).toContain('<circle')
  expect(svg).not.toMatch(/内部标签|未公开的客户备注/)
  await expect(copy).toBeEnabled()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('mail')
})
