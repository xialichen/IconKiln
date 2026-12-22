import { expect, test, type Locator, type Page } from '@playwright/test'

const circle = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'
const square = '<svg viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'

function file(name: string, svg = circle) {
  return { name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) }
}

async function select(page: Page, files: ReturnType<typeof file>[]) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles(files)
  return dialog
}

async function verify(page: Page, name: string, codepoint: string, shape: string) {
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText(codepoint)
  const preview = await details.getByRole('img').getAttribute('src')
  expect(decodeURIComponent(preview!)).toContain('<' + shape)
}

test('选择多份 SVG，逐项说明跳过原因和修正方法，确认后仅正常图形占用码位', async ({ page }) => {
  await page.goto('/')
  const dialog = await select(page, [
    file('round'),
    file('blank', '<svg><g/></svg>'),
    file('broken', '<svg><g></svg>'),
    file('unsupported', '<svg><script/></svg>'),
    file('square', square),
  ])
  await expect(dialog.getByRole('listitem').filter({ hasText: 'blank.svg' })).toContainText(/跳过.*空白.*请/)
  await expect(dialog.getByRole('listitem').filter({ hasText: 'broken.svg' })).toContainText(/跳过.*结构.*请/)
  await expect(dialog.getByRole('listitem').filter({ hasText: 'unsupported.svg' })).toContainText(/跳过.*不支持.*请/)
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText(/新增 2.*跳过 3/)).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 枚图标')).toBeVisible()
  await verify(page, 'round', 'U+F001', 'circle')
  await verify(page, 'square', 'U+F002', 'rect')
})

test('默认按大小写和同批占用追加数字，按名称匹配替换仅覆盖首个有效同名项', async ({ page }) => {
  await page.goto('/')
  const dialog = await select(page, [file('search'), file('search1')])
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  await confirm.click()
  const files = [file('search', square), file('Search'), file('search'), file('search1', '<svg/>')]
  await select(page, files)
  const match = dialog.getByRole('checkbox', { name: '按名称匹配替换' })
  await expect(match).not.toBeChecked()
  const rows = dialog.getByRole('listitem')
  await expect(rows.nth(0)).toContainText('新增 search2')
  await expect(rows.nth(1)).toContainText('新增 Search')
  await expect(rows.nth(2)).toContainText('新增 search3')
  await confirm.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('5 枚图标')).toBeVisible()
  await verify(page, 'search', 'U+F001', 'circle')
  await verify(page, 'search2', 'U+F003', 'rect')
  await verify(page, 'Search', 'U+F004', 'circle')
  await verify(page, 'search3', 'U+F005', 'circle')

  await select(page, [...files, file('new')])
  await match.check()
  await expect(rows.nth(0)).toContainText('替换 search')
  await expect(rows.nth(1)).toContainText('替换 Search')
  await expect(rows.nth(2)).toContainText(/跳过.*同名.*请/)
  await expect(rows.nth(3)).toContainText(/跳过.*空白/)
  await expect(rows.nth(4)).toContainText('新增 new')
  await confirm.click()
  await expect(page.getByText(/新增 1.*替换 2.*跳过 2/)).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('6 枚图标')).toBeVisible()
  await verify(page, 'search', 'U+F001', 'rect')
  await verify(page, 'search1', 'U+F002', 'circle')
  await verify(page, 'Search', 'U+F004', 'circle')
  await verify(page, 'new', 'U+F006', 'circle')
})

async function drop(target: Locator, files: ReturnType<typeof file>[]) {
  const dataTransfer = await target.page().evaluateHandle(inputs => {
    const transfer = new DataTransfer()
    for (const [name, source] of inputs) {
      transfer.items.add(new File([source], name, { type: 'image/svg+xml' }))
    }
    return transfer
  }, files.map(({ name, buffer }) => [name, buffer.toString()]))
  await target.dispatchEvent('dragover', { dataTransfer })
  await target.dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
}

test('导入面板打开后再向图标库拖入同名文件，重新检查和确认损失，只入库最后一次图形', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('region', { name: '图标库' })
  const dialog = page.getByRole('dialog')
  const accept = dialog.getByRole('checkbox', { name: /采用「home」/ })
  const match = dialog.getByRole('checkbox', { name: '按名称匹配替换' })
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  const badge = '<image href="https://assets.invalid/badge.svg" width="6" height="6"/>'
  const withBadge = (svg: string) => file('home', svg.replace('</svg>', badge + '</svg>'))
  await drop(library, [withBadge(circle)])
  await match.check()
  await accept.check()
  await expect(confirm).toBeEnabled()
  await drop(library, [withBadge(square)])
  await expect(accept).not.toBeChecked()
  await expect(confirm).toBeDisabled()
  await expect(match).toBeChecked()
  await accept.check()
  await confirm.click()
  await verify(page, 'home', 'U+F001', 'rect')
})

test('拖入图标库或导入框都可核对明细，取消替换后保留原图且不再默认替换', async ({ page }) => {
  await page.goto('/')
  const library = page.getByRole('region', { name: '图标库' })
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  const match = dialog.getByRole('checkbox', { name: '按名称匹配替换' })
  await drop(library, [file('home'), file('star')])
  await expect(dialog).toBeVisible()
  await confirm.click()
  const changes = [file('home', square), file('star', '<svg/>'), file('mail')]
  await drop(library, changes)
  await match.check()
  await expect(dialog.getByRole('status')).toContainText(/新增 1.*替换 1.*跳过 1/)
  await dialog.getByRole('button', { name: '取消' }).click()
  await verify(page, 'home', 'U+F001', 'circle')
  await expect(page.getByText('2 枚图标')).toBeVisible()

  await page.getByRole('button', { name: '导入 SVG' }).click()
  await drop(dialog, changes)
  await expect(match).not.toBeChecked()
  await expect(dialog.getByRole('status')).toContainText(/新增 2.*替换 0.*跳过 1/)
  await match.check()
  await confirm.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('3 枚图标')).toBeVisible()
  await verify(page, 'home', 'U+F001', 'rect')
  await verify(page, 'star', 'U+F002', 'circle')
  await verify(page, 'mail', 'U+F003', 'circle')
})

test('一千枚图标同批检查时有进度，完成后可回看跳过项，重开后核对首尾', async ({ page }) => {
  await page.goto('/')
  const files = Array.from({ length: 1000 }, (_, i) => file('item-' + i, i % 2 ? square : circle))
  files.splice(500, 0, file('blank', '<svg/>'))
  const dialog = await select(page, files)
  await expect(dialog.getByRole('status')).toContainText(/正在检查.*1001|新增 1000/, { timeout: 1000 })
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText(/新增 1000.*跳过 1/)).toBeVisible()
  await page.getByRole('button', { name: '查看导入明细' }).click({ timeout: 3000 })
  await expect(page.getByRole('listitem').filter({ hasText: 'blank.svg' })).toContainText(/跳过.*空白/)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('1000 枚图标')).toBeVisible()
  await verify(page, 'item-0', 'U+F001', 'circle')
  await verify(page, 'item-999', 'U+F3E8', 'rect')
})

test('按名称匹配替换和新增一次提交，清空搜索，保留选区，一次撤销恢复整批', async ({ page }) => {
  await page.goto('/')
  const arrows = ['arrow-left', 'arrow-right', 'arrow-up', 'arrow-down']
  const dialog = await select(page, arrows.map(name => file(name)))
  const confirm = dialog.getByRole('button', { name: '确认入库' })
  await confirm.click()
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('arrow')
  await page.getByRole('button', { name: '选中搜索结果' }).click()
  const selected = page.getByRole('button', { name: /^查看 /, pressed: true })
  await expect(selected).toHaveText(arrows)
  await select(page, [file('arrow-left', square), file('box')])
  await dialog.getByLabel('按名称匹配替换').check()
  await expect(dialog.getByRole('status')).toContainText(/新增 1.*替换 1/)
  await confirm.click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('匹配 5 · 已选 4')
  await expect(selected).toHaveText(arrows)
  await expect(page.getByRole('button', { name: '查看 box', pressed: false })).toBeVisible()
  await verify(page, 'arrow-left', 'U+F001', 'rect')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(arrows)
  await verify(page, 'arrow-left', 'U+F001', 'circle')
})
