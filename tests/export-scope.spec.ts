import { openExport } from './fixtures/delivery'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { importSvgFiles } from './fixtures/importSvg'

test('标记随项目和历史保存，临时选中不改标记，重开后清除', async ({ page }) => {
  await importSvgFiles(page, ['home', 'star'])
  const mark = page.getByRole('button', { name: '标记 home' })
  const home = page.getByRole('button', { name: '查看 home' })
  const star = page.getByRole('button', { name: '查看 star' })
  await expect(mark).toBeVisible()
  await mark.click()
  await expect(home).toHaveAttribute('aria-pressed', 'false')
  await home.click()
  await home.dragTo(star)
  await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('已选 2')
  await home.click({ modifiers: ['ControlOrMeta'] })
  await expect(home).toHaveAttribute('aria-pressed', 'false')
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: '标记 star' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '历史记录' }).click()
  await expect(page.getByRole('dialog')).toContainText('标记 home')
  await page.getByRole('button', { name: '收起历史', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
})

async function download(page: Page, zip: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 SVG ZIP' }).click()
  await (await pending).saveAs(test.info().outputPath(zip))
  return unzipSync(await readFile(test.info().outputPath(zip)))
}

test('四种导出范围与随包 JSON 一致，空范围不下载，重开后按标记再次交付', async ({ page }) => {
  await importSvgFiles(page, ['tile', 'home', 'mail', 'star'])
  const settings = page.getByRole('button', { name: /导出设置/ })
  const scope = (name: string) => page.getByRole('radio', { name })
  const zip = page.getByRole('button', { name: '导出 SVG ZIP' })
  await expect(settings).toBeVisible()
  await settings.click()
  await expect(scope('全部')).toBeChecked()
  const all = await download(page, 'first.zip')
  const entries = JSON.parse(strFromU8(all['icons.json'])).icons
  expect(entries).toEqual([
    { name: 'tile', file: 'tile.svg', codepoint: 0xf001, svg: expect.stringContaining('r="3"') },
    { name: 'home', file: 'home.svg', codepoint: 0xf002, svg: expect.stringContaining('r="4"') },
    { name: 'mail', file: 'mail.svg', codepoint: 0xf003, svg: expect.stringContaining('r="5"') },
    { name: 'star', file: 'star.svg', codepoint: 0xf004, svg: expect.stringContaining('r="6"') },
  ])
  async function verify(filename: string, indices: number[]) {
    const expected = indices.map(i => entries[i])
    const files = await download(page, filename)
    expect(Object.keys(files).sort()).toEqual(['icons.json', ...expected.map(icon => icon.file)].sort())
    expect(JSON.parse(strFromU8(files['icons.json']))).toEqual({ kind: 'iconkiln.icons', version: 1, icons: expected })
    for (const icon of expected) expect(strFromU8(files[icon.file])).toBe(icon.svg)
  }

  await scope('当前选中').check()
  await expect(zip).toBeDisabled()
  await expect(page.getByText(/当前范围没有图标/)).toBeVisible()
  await page.getByRole('button', { name: '查看 star' }).click()
  await page.getByRole('button', { name: '查看 home' }).click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('已选 2')
  await expect(settings).toContainText(/当前选中.*2/)
  await verify('selected.zip', [1, 3])
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(settings).toContainText(/当前选中.*0/)
  await openExport(page)
  await expect(zip).toBeDisabled()
  await expect(page.getByText(/当前范围没有图标/)).toBeVisible()
  await expect(page.getByRole('region', { name: '图标详情' })).toBeHidden()
  await expect(scope('当前选中')).toBeChecked()
  await scope('已标记').check()
  await expect(zip).toBeDisabled()
  await page.getByRole('button', { name: '标记 tile' }).click()
  await page.getByRole('button', { name: '标记 star' }).click()
  await verify('marked.zip', [0, 3])
  await scope('未标记').check()
  await verify('unmarked.zip', [1, 2])
  await scope('已标记').check()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(settings).toContainText(/已标记.*2/)
  await openExport(page)
  await verify('reopened.zip', [0, 3])
  await scope('当前选中').check()
  await expect(zip).toBeDisabled()
  await scope('全部').check()
  await verify('second.zip', [0, 1, 2, 3])
})

test('大小写不同的文件默认各自交付，预览并保存文件名前后缀和码位，解压后互不覆盖', async ({ page }, info) => {
  await importSvgFiles(page, ['search', 'Search'])
  await openExport(page)
  const warning = page.getByRole('alert')
  await expect(warning).toContainText(/大小写.*解压.*码位后缀/)
  expect(Object.keys(await download(page, 'case.zip')).sort()).toEqual(['Search.svg', 'icons.json', 'search.svg'])
  const settings = page.getByRole('button', { name: /导出设置/ })
  await page.getByLabel('文件名前缀').fill('ui-')
  await page.getByLabel('文件名后缀').fill('-24')
  await expect(warning).toContainText('ui-search-24.svg')
  await expect(warning).toContainText('ui-Search-24.svg')
  await page.getByRole('radio', { name: '当前选中' }).check()
  await page.getByRole('button', { name: '查看 Search', exact: true }).click()
  await expect(warning).toHaveCount(0)
  await page.getByRole('radio', { name: '全部' }).check()
  await page.getByRole('checkbox', { name: /码位后缀/ }).check()
  await expect(warning).toHaveCount(0)
  const preview = page.getByRole('list', { name: '文件名预览' })
  const files = ['ui-search-24-U0xF001.svg', 'ui-Search-24-U0xF002.svg']
  for (const file of files) await expect(preview.getByText(file, { exact: true })).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await settings.click()
  await expect(page.getByLabel('文件名前缀')).toHaveValue('ui-')
  await expect(page.getByLabel('文件名后缀')).toHaveValue('-24')
  await expect(page.getByRole('checkbox', { name: /码位后缀/ })).toBeChecked()
  const zip = await download(page, 'with-codepoint.zip')
  expect(Object.keys(zip).sort()).toEqual(['icons.json', ...files].sort())
  expect(JSON.parse(strFromU8(zip['icons.json'])).icons).toEqual([
    { name: 'search', codepoint: 0xf001, file: files[0], svg: strFromU8(zip[files[0]]) },
    { name: 'Search', codepoint: 0xf002, file: files[1], svg: strFromU8(zip[files[1]]) },
  ])
  for (const file of files) await writeFile(info.outputPath(file), zip[file], { flag: 'wx' })
})

test('长名称截断后路径相同时禁止下载，追加码位保留自定义后缀并清理路径分隔符', async ({ page }) => {
  const common = '木'.repeat(90)
  await importSvgFiles(page, [common + 'a', common + 'b'])
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel('文件名前缀').fill('../')
  await page.getByLabel('文件名后缀').fill('-small')
  await expect(page.getByRole('button', { name: '导出 SVG ZIP' })).toBeDisabled()
  for (const name of [common + 'a', common + 'b']) await expect(page.getByRole('alert')).toContainText(name)
  await page.getByRole('checkbox', { name: /码位后缀/ }).check()
  await expect(page.getByRole('alert')).toHaveCount(0)
  const files = await download(page, 'long.zip')
  const one = '_' + '木'.repeat(78) + '-small-U0xF001.svg'
  const two = '_' + '木'.repeat(78) + '-small-U0xF002.svg'
  expect(Object.keys(files).sort()).toEqual([one, two, 'icons.json'].sort())
})

test('系统保留名的保护符、名称和后缀一起计入文件长度限制', async ({ page }) => {
  await importSvgFiles(page, ['CON.' + 'x'.repeat(250)])
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel('文件名后缀').fill('-small')
  const files = await download(page, 'reserved.zip')
  expect(Object.keys(files).sort()).toEqual(['_CON.' + 'x'.repeat(240) + '-small.svg', 'icons.json'])
})
