import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Page } from '@playwright/test'
import { button } from './fixtures/workbench'
import { strFromU8, unzipSync } from 'fflate'
import type { BackupFile } from '../src/projects/backup'
import { openExport } from './fixtures/delivery'
import { importSvgFiles, pasteSvg } from './fixtures/importSvg'

function sets(page: Page) {
  return page.getByRole('combobox', { name: '当前标记集' })
}

async function createSet(page: Page, name: string) {
  await button(page, '新建标记集').click()
  await page.getByLabel('标记集名称').fill(name)
  await button(page, '创建标记集').click()
}

test('标记集长名称不挤出工具栏，可展开选择，Esc 只收起列表', async ({ page }) => {
  await importSvgFiles(page, ['home'])
  const name = '官网-' + 'navigation'.repeat(6)
  await createSet(page, name)
  const picker = sets(page)
  const longOption = picker.getByRole('option', { name })
  await picker.click()
  await expect(longOption).toBeInViewport({ ratio: 1 })
  for (const element of [picker, longOption]) {
    expect(await element.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await picker.getByRole('option', { name: '默认标记集' }).click()
  await expect(picker).toHaveAttribute('title', /默认标记集/)

  await button(page, '批量操作').click()
  await picker.click()
  await page.keyboard.press('ArrowDown')
  await expect(longOption).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
  await expect(picker).toHaveAttribute('title', /默认标记集/)
  await expect(button(page, '收起批量操作')).toBeVisible()
})

test('新建空标记集可撤销、重做，切换标记集保留选区且不增加历史', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail'])
  await button(page, '标记 home').click()
  await button(page, '查看 home').dragTo(button(page, '查看 mail'))
  await expect(sets(page)).toBeVisible()
  await createSet(page, '官网')
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'false')
  await sets(page).selectOption({ label: '默认标记集' })
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
  await sets(page).selectOption({ label: '官网' })
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(['home', 'mail'])
  await button(page, '历史记录').click()
  await expect(page.getByRole('dialog', { name: '历史记录' })).toContainText(/#3.*新建标记集.*官网.*当前/)
  await button(page, '撤销').click()
  await expect(sets(page).getByRole('option', { name: '官网' })).toHaveCount(0)
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '重做').click()
  await sets(page).selectOption({ label: '官网' })
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'false')
})

test('工具栏标记整个选区，取消只作用于当前集，两个操作各记一步', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail', 'book'])
  await button(page, '查看 home').dragTo(button(page, '查看 mail'))
  await createSet(page, '官网')
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  const add = toolbar.getByRole('button', { name: '加标记' })
  const remove = toolbar.getByRole('button', { name: '取消标记' })
  await search.fill('book')
  await expect(add).toBeEnabled()
  await add.click()
  await search.fill(':marked')
  const visible = page.getByRole('button', { name: /^查看 / })
  await expect(visible).toHaveText(['home', 'mail'])
  await button(page, '撤销').click()
  await expect(visible).toHaveCount(0)
  await button(page, '重做').click()
  await expect(visible).toHaveText(['home', 'mail'])
  await createSet(page, '后台')
  await expect(toolbar).toContainText('匹配 0 · 已选 2')
  await add.click()
  await expect(visible).toHaveText(['home', 'mail'])
  await remove.click()
  await expect(visible).toHaveCount(0)
  await button(page, '历史记录').click()
  const history = page.getByRole('dialog', { name: '历史记录' })
  await expect(history.getByRole('button', { name: /#5.*标记 2 枚图标.*后台/ })).toBeVisible()
  await expect(history.getByRole('button', { name: /#6.*取消标记 2 枚图标.*后台/ })).toBeDisabled()
  await button(page, '撤销').click()
  await expect(visible).toHaveText(['home', 'mail'])
  await button(page, '重做').click()
  await expect(visible).toHaveCount(0)
  await sets(page).selectOption({ label: '官网' })
  await expect(visible).toHaveText(['home', 'mail'])
})

test('批量面板可对混合选区直接加标记或取消，按实际变化数操作', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail', 'book'])
  await button(page, '标记 home').click()
  await button(page, '标记 book').click()
  await button(page, '查看 home').dragTo(button(page, '查看 mail'))
  await button(page, '批量操作').click()
  const batch = page.getByRole('region', { name: '批量操作' })
  await expect(batch).toContainText(/拖动.*Ctrl/)
  await expect(batch.getByRole('combobox', { name: '当前标记集' })).toBeVisible()
  const add = batch.getByRole('button', { name: '加标记' })
  const remove = batch.getByRole('button', { name: '取消标记' })
  await expect(add).toContainText('1')
  await expect(remove).toContainText('1')
  await remove.click()
  await expect(remove).toBeDisabled()
  await expect(button(page, '标记 book')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'false')
  await button(page, '撤销').click()
  await add.click()
  await expect(add).toBeDisabled()
  await expect(remove).toContainText('2')
  await expect(batch.getByRole('button', { name: '选中已标记' })).toContainText('3')
  await createSet(page, '官网')
  await expect(remove).toBeDisabled()
  await expect(add).toContainText('2')
  await button(page, '清空选区').click()
  await expect(add).toBeDisabled()
})

const arrows = ['arrow-left', 'arrow-up', 'arrow-right', 'arrow-down']
const sample = [...arrows, 'home', 'mail']

async function checkPackage(download: Download, names: string[], combined = false) {
  const zip = unzipSync(await readFile(await download.path()))
  const icons = names.map(name => {
    const index = sample.indexOf(name)
    const file = (combined ? 'svg/ui-' : '') + name + '.svg'
    const svg = strFromU8(zip[file])
    expect(svg).toContain('r="' + (index + 3) + '"')
    return { name, file, codepoint: 0xf001 + index, svg }
  })
  expect(JSON.parse(strFromU8(zip['icons.json']))).toEqual({ kind: 'iconkiln.icons', version: 1, icons })
  const files = [...icons.map(icon => icon.file), 'icons.json']
  if (combined) files.push('font/demo.html', 'font/style.css',
    ...['ttf', 'otf', 'woff', 'woff2'].map(ext => 'font/fonts/icons.' + ext))
  expect(Object.keys(zip).sort()).toEqual(files.sort())
  for (const data of Object.values(zip)) {
    expect(Buffer.from(data).toString('utf8')).not.toMatch(/官网|后台|markSetIds/)
  }
}

test('在导出面板切换标记集只更新下一份包，范围为空禁用下载，选区始终保留四枚箭头', async ({ page }) => {
  test.setTimeout(60_000)
  await importSvgFiles(page, sample)
  await button(page, '查看 arrow-left').dragTo(button(page, '查看 arrow-down'))
  await createSet(page, '后台')
  await createSet(page, '官网')
  await button(page, '加标记').click()
  const panel = await openExport(page)
  await expect(panel.getByRole('combobox', { name: '当前标记集' })).toBeVisible()
  const settings = page.getByRole('button', { name: /^导出设置/ })
  await panel.getByRole('radio', { name: '已标记 4' }).check()
  await expect(settings).toContainText(/官网.*已标记 4/)
  await expect(panel.getByRole('radio', { name: '未标记 2' })).toBeVisible()
  await page.getByLabel('文件名前缀').fill('ui-')
  await button(page, '图标字体').click()
  const combined = button(page, '下载组合包（SVG + 字体）')
  await expect(combined).toBeEnabled({ timeout: 30_000 })
  const download = page.waitForEvent('download')
  await combined.click()
  await sets(page).selectOption({ label: '后台' })
  await page.getByLabel('文件名前缀').clear()
  await checkPackage(await download, arrows, true)
  await expect(settings).toContainText(/后台.*已标记 0/)
  await expect(panel.getByRole('radio', { name: '已标记 0' })).toBeChecked()
  await expect(button(page, '导出 SVG ZIP')).toBeDisabled()
  await expect(button(page, '下载字体 ZIP')).toBeDisabled()
  await expect(combined).toBeDisabled()
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(arrows)
  async function checkSvg(scope: string, names: string[]) {
    await panel.getByRole('radio', { name: scope }).check()
    const pending = page.waitForEvent('download')
    await button(page, '导出 SVG ZIP').click()
    await checkPackage(await pending, names)
  }
  await checkSvg('未标记 6', sample)
  await checkSvg('当前选中 4', arrows)
  await sets(page).selectOption({ label: '官网' })
  await expect(panel.getByRole('radio', { name: '当前选中 4' })).toBeChecked()
  await checkSvg('未标记 2', ['home', 'mail'])
  await checkSvg('已标记 4', arrows)
})

async function shareHome(page: Page) {
  await importSvgFiles(page, ['home', 'mail'])
  await button(page, '标记 home').click()
  await createSet(page, '后台')
  await button(page, '标记 home').click()
  await sets(page).selectOption({ label: '默认标记集' })
  await button(page, '批量操作').click()
  const rename = button(page, '重命名标记集')
  await expect(rename).toBeEnabled()
  await rename.click()
  const name = page.getByLabel('标记集名称')
  await name.fill(' 后台 ')
  await expect(page.getByRole('alert')).toContainText('同名标记集')
  await expect(button(page, '保存名称')).toBeDisabled()
  await name.fill(' 官方网站 ')
  await button(page, '保存名称').click()
  await openExport(page)
  await page.getByRole('radio', { name: '已标记 1' }).check()
  await expect(page.getByRole('button', { name: /^导出设置/ })).toContainText(/官方网站.*已标记 1/)
}

test('给默认标记集命名并换图后重开，两个集都看到同一份新图形和原码位', async ({ page }) => {
  await shareHome(page)
  await button(page, '查看 home').dblclick()
  await page.getByRole('textbox', { name: 'SVG 源码' }).fill('<svg viewBox="0 0 24 24"><rect width="20" height="16"/></svg>')
  await button(page, '确认替换').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: /^导出设置/ })).toContainText(/官方网站.*已标记 1/)
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(['home', 'mail'])
  await button(page, '查看 home').click()
  await openExport(page)
  for (const label of ['官方网站', '后台']) {
    await sets(page).selectOption({ label })
    await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
    const pending = page.waitForEvent('download')
    await button(page, '导出 SVG ZIP').click()
    const zip = unzipSync(await readFile(await (await pending).path()))
    const svg = strFromU8(zip['home.svg'])
    expect(svg).toContain('<rect')
    expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
      { name: 'home', file: 'home.svg', codepoint: 0xf001, svg },
    ])
  }
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const backup = page.waitForEvent('download')
  await button(page, '下载项目备份').click()
  const { project, icons }: BackupFile = JSON.parse(await readFile(await (await backup).path(), 'utf8'))
  const home = icons[project.order[0]]
  expect(home.id).toBe(icons.find(icon => icon.name === 'home' && icon.svg.includes('<circle'))?.id)
  expect(home.markSetIds).toHaveLength(2)
})

test('从备份恢复后按标记集名称切换历史，删除可恢复两组标记，同名新图标不继承', async ({ page, browser }) => {
  await shareHome(page)
  await sets(page).selectOption({ label: '后台' })
  await button(page, '标记 mail').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const backup = page.waitForEvent('download')
  await button(page, '下载项目备份').click()
  const file = test.info().outputPath('sets.json')
  await (await backup).saveAs(file)

  const clean = await browser.newPage()
  await clean.goto('/')
  await clean.getByRole('link', { name: '项目列表' }).click()
  await clean.getByLabel('选择项目备份').setInputFiles(file)
  await clean.getByRole('link', { name: '未命名项目（恢复副本）' }).click()
  const settings = clean.getByRole('button', { name: /^导出设置/ })
  await expect(settings).toContainText(/后台.*已标记 2/)
  await sets(clean).selectOption({ label: '官方网站' })
  await expect(settings).toContainText(/官方网站.*已标记 1/)
  await button(clean, '历史记录').click()
  const rename = clean.getByRole('button', { name: /重命名标记集.*官方网站/ })
  await expect(rename).toBeEnabled()
  await rename.click()
  await button(clean, '撤销').click()
  await expect(settings).toContainText(/默认标记集.*已标记 1/)
  await button(clean, '重做').click()
  await expect(settings).toContainText(/官方网站.*已标记 1/)

  await button(clean, '查看 home').click()
  await button(clean, '删除图标').click()
  await expect(settings).toContainText('已标记 0')
  await button(clean, '撤销').click()
  const details = clean.getByRole('region', { name: '图标详情' })
  for (const restored of [true, false]) {
    if (!restored) {
      await button(clean, '删除图标').click()
      await pasteSvg(clean, 'home', '<svg viewBox="0 0 24 24"><rect width="6" height="8"/></svg>')
    }
    await button(clean, '查看 home').click()
    await expect(details).toContainText(restored ? 'U+F001' : 'U+F003')
    for (const label of ['后台', '官方网站']) {
      await sets(clean).selectOption({ label })
      await expect(button(clean, '标记 home')).toHaveAttribute('aria-pressed', String(restored))
    }
  }
  await clean.close()
})
