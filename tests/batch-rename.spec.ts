import { expect, test, type Page } from '@playwright/test'
import { checkDelivery, openExport } from './fixtures/delivery'
import { addTag, setNote } from './fixtures/iconMetadata'
import { importSvgFiles } from './fixtures/importSvg'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function checkPackage(page: Page, names: string[]) {
  const panel = await openExport(page)
  await button(page, '图标字体').click()
  await panel.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' }).check()
  const download = button(page, '下载组合包（SVG + 字体）')
  await expect(download).toBeEnabled({ timeout: 30_000 })
  const pending = page.waitForEvent('download')
  await download.click()
  const path = test.info().outputPath('renamed.zip')
  await (await pending).saveAs(path)
  await checkDelivery(page, path, names.map((name, index) => ({
    name, codepoint: 0xf001 + index,
    svg: `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="${index + 3}"></circle></svg>`,
  })), 'both')
}

test('选中四枚箭头去掉前缀，保留选区与整理信息，整批撤销重做后按新名称交付', async ({ page }) => {
  test.setTimeout(60_000)
  const arrows = ['arrow-up', 'arrow-down', 'arrow-left', 'arrow-right']
  const renamed = ['up1', 'down', 'left', 'right']
  await importSvgFiles(page, ['up', ...arrows, 'mail'])
  await button(page, '查看 arrow-up').click()
  await button(page, '标记 arrow-up').click()
  await addTag(page, '向上')
  await setNote(page, '返回顶部')
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('arrow')
  await button(page, '选中搜索结果').click()
  await button(page, '批量操作').click()
  const panel = page.getByRole('region', { name: '批量操作' })
  await expect(panel.getByRole('radio', { name: '选中项', exact: true })).toBeChecked()
  await panel.getByLabel('查找').fill('arrow-')
  const rename = button(page, '批量改名 4 枚')
  await expect(rename).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath('selected.png') })
  await rename.click()
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  await expect(search).toHaveValue('arrow')
  await expect(toolbar).toContainText('匹配 0 · 已选 4')
  await button(page, '已选 4').click()
  const selection = page.getByRole('button', { name: /^查看 /, pressed: true })
  await expect(selection).toHaveText(renamed)
  await button(page, '撤销').click()
  await expect(selection).toHaveText(arrows)
  await button(page, '重做').click()
  await expect(selection).toHaveText(renamed)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(['up', ...renamed, 'mail'])
  await expect(button(page, '标记 up1')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '查看 up1').click()
  await expect(button(page, '移除标签 向上')).toBeVisible()
  await expect(page.getByRole('textbox', { name: '备注' })).toHaveValue('返回顶部')
  await checkPackage(page, ['up', ...renamed, 'mail'])
})

test('全库查找包含筛选外图标，重名顺延且只提交实际改名的图标', async ({ page }) => {
  test.setTimeout(60_000)
  const names = ['up', 'up1', 'arrow-up', 'arrow-arrow-up', 'arrow-down', 'mail']
  await importSvgFiles(page, names)
  await button(page, '批量操作').click()
  const panel = page.getByRole('region', { name: '批量操作' })
  const find = panel.getByLabel('查找')
  const none = button(page, '批量改名 0 枚')
  await find.fill('arrow-')
  await expect(none).toBeDisabled()
  await button(page, '查看 arrow-up').click()
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('mail')
  await expect(button(page, '批量改名 1 枚')).toBeEnabled()
  const scope = panel.getByRole('group', { name: '批量范围' })
  await scope.getByRole('radio', { name: '全库', exact: true }).check()
  await expect(button(page, '批量改名 3 枚')).toBeEnabled()
  await find.fill('missing')
  await expect(none).toBeDisabled()
  // 去掉 up1 的 1 会撞上 up，追加数字后仍叫 up1，不能多记一条历史。
  await find.fill('1')
  await expect(none).toBeDisabled()
  await find.fill('arrow-')
  await button(page, '批量改名 3 枚').click()
  await expect(search).toHaveValue('mail')
  await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('匹配 1 · 已选 1')
  await search.clear()
  const renamed = ['up', 'up1', 'up2', 'up3', 'down', 'mail']
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(renamed)
  await expect(button(page, '查看 up2')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '历史记录').click()
  const history = page.getByRole('dialog', { name: '历史记录' })
  await expect(history.getByRole('button', { name: /#2.*批量改名 3 枚图标.*当前/ })).toBeDisabled()
  await button(page, '撤销').click()
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(names)
  await button(page, '重做').click()
  await checkPackage(page, renamed)
})
