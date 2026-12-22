import { expect, test, type Page } from '@playwright/test'
import { importSvgFiles } from './fixtures/importSvg'

function tile(page: Page, name: string) {
  return page.getByRole('button', { name: '查看 ' + name, exact: true })
}

test('单击改选，网格、选区工具栏和图标详情始终指向同一枚图标', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail'])
  const details = page.getByRole('region', { name: '图标详情' })
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  await expect(details).toBeHidden()
  await expect(page.getByRole('button', { name: 'AI 修改' })).toBeHidden()
  await expect(toolbar).toContainText('匹配 2')

  for (const [name, other, codepoint, shape] of [
    ['home', 'mail', 'U+F001', 'r="3"'],
    ['mail', 'home', 'U+F002', 'r="4"'],
  ]) {
    await tile(page, name).click()
    await expect(tile(page, name)).toHaveAttribute('aria-pressed', 'true')
    await expect(tile(page, other)).toHaveAttribute('aria-pressed', 'false')
    await expect(toolbar).toContainText(name)
    await expect(details.getByRole('heading')).toHaveText(name)
    await expect(details).toContainText(codepoint)
    const image = details.getByRole('img', { name })
    await expect(image).toBeVisible()
    expect(decodeURIComponent((await image.getAttribute('src'))!)).toContain(shape)
    await expect(page.getByRole('button', { name: 'AI 修改' })).toBeEnabled()
  }
})

test('拖动框选多枚收起单枚操作，清空后不保留目标，选区和焦点不进入历史', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail', 'star', 'menu'])
  await tile(page, 'menu').click()
  await tile(page, 'home').dragTo(tile(page, 'star'))
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  await expect(toolbar).toContainText('已选 3')
  for (const name of ['home', 'mail', 'star']) await expect(tile(page, name)).toHaveAttribute('aria-pressed', 'true')
  await expect(tile(page, 'menu')).toHaveAttribute('aria-pressed', 'false')
  const details = page.getByRole('region', { name: '图标详情' })
  const modify = page.getByRole('button', { name: 'AI 修改' })
  await expect(details).toBeHidden()
  await expect(modify).toBeHidden()

  await toolbar.getByRole('button', { name: '清空选区' }).click()
  await expect(toolbar).not.toContainText('已选')
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveCount(0)
  await expect(details).toBeHidden()
  await expect(modify).toBeHidden()
  await tile(page, 'mail').focus()
  await expect(details).toBeHidden()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
})

test('方向键按网格移动，Enter 就地改名，输入时不改变选区', async ({ page }) => {
  await importSvgFiles(page, ['home', 'mail', ...Array.from({ length: 12 }, (_, i) => 'box-' + i)])
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  const details = page.getByRole('region', { name: '图标详情' })
  const mail = tile(page, 'mail')
  await tile(page, 'home').click()
  await page.keyboard.press('ArrowRight')
  await expect(mail).toBeFocused()
  await expect(toolbar).toContainText('mail')
  await page.keyboard.press('ArrowDown')
  const nextRow = page.getByRole('button', { name: /^查看 box-/, pressed: true })
  await expect(nextRow).toBeFocused()
  expect((await nextRow.boundingBox())!.x).toBeCloseTo((await mail.boundingBox())!.x)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  const field = page.getByRole('textbox', { name: '图标名称' })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('mail')
  await field.fill('home')
  await field.press('ArrowLeft')
  await field.press('Enter')
  await expect(details.getByRole('alert')).toContainText('已存在')
  await expect(mail).toHaveAttribute('aria-pressed', 'true')
  await field.press('Tab')
  await expect(details.getByRole('heading')).toHaveText('mail')

  await mail.press('Enter')
  await field.fill('inbox')
  await field.press('Enter')
  await expect(tile(page, 'inbox')).toBeFocused()
  await expect(tile(page, 'inbox')).toHaveAttribute('aria-pressed', 'true')
  await expect(toolbar).toContainText('inbox')
  await expect(details).toContainText('U+F002')
  await page.keyboard.press('ArrowLeft')
  await expect(tile(page, 'home')).toBeFocused()
  await expect(toolbar).toContainText('home')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  await undo.click()
  await expect(mail).toBeVisible()
  await undo.click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
})

test('撤销入库移出选区，重做时仍需主动选择', async ({ page }) => {
  await importSvgFiles(page, ['home'])
  await tile(page, 'home').click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(tile(page, 'home')).toBeHidden()
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(tile(page, 'home')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('region', { name: '图标详情' })).toBeHidden()
})

test('桌面选中后详情在网格右侧，框选途中图标位置保持稳定', async ({ page }) => {
  await importSvgFiles(page, Array.from({ length: 30 }, (_, i) => 'icon-' + i))
  const first = tile(page, 'icon-0')
  const last = tile(page, 'icon-5')
  await first.click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toBeInViewport()
  const { x, y, width, height } = (await last.boundingBox())!
  expect((await details.boundingBox())!.x).toBeGreaterThan(x + width)
  await first.hover()
  await page.mouse.down()
  try {
    await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 })
    await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('已选 6')
    expect((await last.boundingBox())!.x).toBeCloseTo(x)
  } finally {
    await page.mouse.up()
  }
  await expect(details).toBeHidden()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
})
