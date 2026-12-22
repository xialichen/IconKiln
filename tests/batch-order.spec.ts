import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { BackupFile } from '../src/projects/backup'
import { addTag, setNote } from './fixtures/iconMetadata'
import { importSvgFiles } from './fixtures/importSvg'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test('只按名称排序选区，筛选外的选中项一起移动，未选图标位置保持不变', async ({ page }) => {
  const initial = ['row-10', 'mail', 'row-1', 'home', 'row-2', 'book']
  const ordered = ['row-1', 'mail', 'row-2', 'home', 'row-10', 'book']
  await importSvgFiles(page, initial)
  await button(page, '查看 row-2').click()
  await page.keyboard.down('Control')
  await button(page, '查看 row-10').click()
  await button(page, '查看 row-1').click()
  await page.keyboard.up('Control')
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('row-2 | home')
  const grid = page.getByRole('button', { name: /^查看 / })
  await expect(grid).toHaveText(['home', 'row-2'])
  await button(page, '批量操作').click()
  const scope = page.getByRole('group', { name: '批量范围' })
  await expect(scope.getByRole('radio', { name: '选中项' })).toBeChecked()
  const sort = button(page, '按名称排序')
  await expect(sort).toBeEnabled()
  await sort.click()
  await expect(grid).toHaveText(['row-2', 'home'])
  await expect(sort).toBeDisabled()
  await search.clear()
  await expect(grid).toHaveText(ordered)
  const selected = page.getByRole('button', { name: /^查看 /, pressed: true })
  await expect(selected).toHaveText(['row-1', 'row-2', 'row-10'])
  await button(page, '撤销').click()
  await expect(grid).toHaveText(initial)
  await expect(selected).toHaveText(['row-10', 'row-1', 'row-2'])
  await button(page, '重做').click()
  await expect(grid).toHaveText(ordered)
})

test('不足两枚时禁用排序，切换批量范围后按网格现有顺序反转选中项或全库', async ({ page }) => {
  const initial = ['mail', 'home', 'star', 'book']
  await importSvgFiles(page, initial)
  await button(page, '批量操作').click()
  const sort = button(page, '按名称排序')
  const reverse = button(page, '反转顺序')
  await expect(sort).toBeDisabled()
  await expect(reverse).toBeDisabled()
  await button(page, '查看 star').click()
  await expect(sort).toBeDisabled()
  await expect(reverse).toBeDisabled()
  await button(page, '查看 mail').click({ modifiers: ['Control'] })
  await reverse.click()
  const grid = page.getByRole('button', { name: /^查看 / })
  await expect(grid).toHaveText(['star', 'home', 'mail', 'book'])
  await page.getByRole('radio', { name: '全库' }).check()
  await reverse.click()
  await expect(grid).toHaveText(['book', 'mail', 'home', 'star'])
  await sort.click()
  await expect(grid).toHaveText(['book', 'home', 'mail', 'star'])
  await expect(sort).toBeDisabled()
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(['mail', 'star'])
  const undo = button(page, '撤销')
  await undo.click()
  await expect(grid).toHaveText(['book', 'mail', 'home', 'star'])
  await undo.click()
  await expect(grid).toHaveText(['star', 'home', 'mail', 'book'])
  await undo.click()
  await expect(grid).toHaveText(initial)
  await undo.click()
  await expect(grid).toHaveCount(0)
  await expect(undo).toBeDisabled()
})

test('重开和恢复备份后可逐步撤销全库和局部重排，沿用原图形、码位及整理信息', async ({ page }, info) => {
  const initial = ['star', 'home', 'mail']
  await importSvgFiles(page, initial)
  await button(page, '查看 star').click()
  await button(page, '标记 star').click()
  await addTag(page, '星形')
  await setNote(page, '用于收藏')
  await button(page, '批量操作').click()
  await page.getByRole('radio', { name: '全库' }).check()
  await button(page, '按名称排序').click()
  await page.getByRole('radio', { name: '选中项' }).check()
  await button(page, '查看 home').click({ modifiers: ['Control'] })
  await button(page, '反转顺序').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()

  async function checkHistory() {
    await button(page, '历史记录').click()
    const history = page.getByRole('dialog', { name: '历史记录' })
    await expect(history.getByRole('button', { name: /调整图标顺序/ })).toHaveCount(2)
    await button(page, '收起历史').click()
    await button(page, '查看 star').click()
    const details = page.getByRole('region', { name: '图标详情' })
    const grid = page.getByRole('button', { name: /^查看 / })
    const sorted = ['home', 'mail', 'star']
    const reversed = ['star', 'mail', 'home']
    await expect(grid).toHaveText(reversed)
    await expect(button(page, '标记 star')).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, '移除标签 星形')).toBeVisible()
    await expect(details.getByLabel('备注')).toHaveValue('用于收藏')
    await expect(details).toContainText('U+F001')
    await button(page, '撤销').click()
    await expect(grid).toHaveText(sorted)
    await expect(details).toContainText('U+F001')
    await button(page, '撤销').click()
    await expect(grid).toHaveText(initial)
    await button(page, '重做').click()
    await expect(grid).toHaveText(sorted)
    await button(page, '重做').click()
    await expect(grid).toHaveText(reversed)
    await expect(details).toContainText('U+F001')
  }

  await checkHistory()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const download = page.waitForEvent('download')
  await button(page, '下载项目备份').click()
  const path = info.outputPath('order.json')
  await (await download).saveAs(path)
  const { history, project, icons }: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  // 两次重排都必须沿用原图标记录。即使换回相同的 SVG，也会留下新的图形记录。
  const [before, sorted, reversed] = history.nodes.slice(-3)
  const [star, home, mail] = before.order
  expect(sorted.order).toEqual([home, mail, star])
  expect(reversed.order).toEqual([star, mail, home])
  expect(project.order.map(i => [icons[i].name, icons[i].codepoint])).toEqual([
    ['star', 0xf001], ['mail', 0xf003], ['home', 0xf002],
  ])
  await page.getByLabel('选择项目备份').setInputFiles(path)
  await page.getByRole('link', { name: '未命名项目（恢复副本）' }).click()
  await checkHistory()
})
