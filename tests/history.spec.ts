import { expect, test, type Page } from '@playwright/test'

const square = '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20"/></svg>'
const circle = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function add(page: Page, name: string, svg = square) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await button(page, '确认入库').click()
  await button(page, '查看 ' + name).click()
}

async function rename(page: Page, name: string) {
  await button(page, '改名').click()
  await page.getByLabel('图标名称').fill(name)
  await page.getByLabel('图标名称').press('Enter')
}

async function checkIcon(page: Page, name: string, shape: string, codepoint = 'U+F001') {
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details.getByRole('heading')).toHaveText(name)
  await expect(details).toContainText(codepoint)
  const preview = await details.getByRole('img', { name }).getAttribute('src')
  expect(decodeURIComponent(preview!)).toContain(shape)
}

test('换入相同 SVG 也显示替换历史，和新增一起导入时计入批量更新', async ({ page }) => {
  await page.goto('/')
  await add(page, 'tile')
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(square)
  await button(page, '确认替换').click()
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(['tile.svg', 'copy.svg'].map(name => ({
    name, mimeType: 'image/svg+xml', buffer: Buffer.from(square),
  })))
  await page.getByLabel('按名称匹配替换').check()
  await button(page, '确认入库').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await button(page, '历史记录').click()
  const history = page.getByRole('dialog', { name: '历史记录' })
  await expect(history.getByRole('button', { name: /#2.*替换 tile/ })).toBeVisible()
  await expect(history.getByRole('button', { name: /#3.*批量更新 2 枚图标/ })).toBeVisible()
})

test('入库、替换、改名、删除逐步撤销和重做，浏览和取消预览不占历史', async ({ page }) => {
  await page.goto('/')
  await add(page, 'tile')
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(circle)
  await button(page, '确认替换').click()
  await rename(page, 'dot')
  await button(page, '查看 dot').click()
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(square)
  await expect(page.getByRole('img', { name: '替换预览' })).toBeVisible()
  await button(page, '取消').click()
  const remove = page.getByRole('toolbar', { name: '选区' }).getByRole('button', { name: '删除图标' })
  await expect(remove).toBeEnabled()
  await remove.click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('0 枚图标')).toBeVisible()

  const undo = button(page, '撤销')
  const redo = button(page, '重做')
  await expect(undo).toBeEnabled()
  await undo.click()
  await button(page, '查看 dot').click()
  await checkIcon(page, 'dot', '<circle')
  // 详情跟随同一枚图标，改名和换图后无需按名称重新选择。
  await undo.click()
  await checkIcon(page, 'tile', '<circle')
  await undo.click()
  await checkIcon(page, 'tile', '<rect')
  await undo.click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await expect(undo).toBeDisabled()
  await redo.click()
  await button(page, '查看 tile').click()
  await checkIcon(page, 'tile', '<rect')
  await redo.click()
  await checkIcon(page, 'tile', '<circle')
  await redo.click()
  await checkIcon(page, 'dot', '<circle')
  await redo.click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await expect(redo).toBeDisabled()
})

async function switchTo(page: Page, change: string) {
  await button(page, '历史记录').click()
  const dialog = page.getByRole('dialog', { name: '历史记录' })
  await dialog.getByRole('button', { name: change }).click()
  await expect(dialog).toBeHidden()
}

test('重开后记住分支及其重做方向，切换时保留项目名、颜色和其他分支的码位归属', async ({ page }) => {
  await page.goto('/')
  await add(page, 'tile')
  await rename(page, 'first')
  await button(page, '撤销').click()
  await rename(page, 'second')
  await expect(button(page, '历史记录')).toBeEnabled()
  await switchTo(page, '改名为 first')
  await checkIcon(page, 'first', '<rect')
  await button(page, '撤销').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.close()

  const next = await page.context().newPage()
  await next.goto('/')
  await button(next, '编辑项目').click()
  await next.getByLabel('项目名称').fill('官网')
  await next.getByRole('radio', { name: '绿色' }).check()
  await button(next, '保存更改').click()
  await next.getByRole('link', { name: '官网' }).click()
  await button(next, '查看 tile').click()
  await button(next, '重做').click()
  await checkIcon(next, 'first', '<rect')
  await switchTo(next, '改名为 second')
  await checkIcon(next, 'second', '<rect')
  await expect(next.getByRole('heading', { name: '官网' })).toBeVisible()
  await expect(next.getByRole('img', { name: '绿色' })).toBeVisible()

  await button(next, '撤销').click()
  await button(next, '撤销').click()
  await add(next, 'tile', circle)
  await checkIcon(next, 'tile', '<circle', 'U+F002')
  await switchTo(next, '改名为 first')
  await button(next, '查看 first').click()
  await checkIcon(next, 'first', '<rect')
  await add(next, 'tile')
  await checkIcon(next, 'tile', '<rect', 'U+F003')
})

test('近期历史只保留 50 步改动和起点，清理旧分支后新增也不复用旧码位', async ({ page }) => {
  await page.goto('/')
  await add(page, 'old')
  await button(page, '撤销').click()
  await add(page, 'tile')
  for (let step = 1; step <= 50; step++) await rename(page, 'tile' + step)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await button(page, '历史记录').click()
  const dialog = page.getByRole('dialog', { name: '历史记录' })
  await expect(dialog.getByRole('button', { name: /入库 old/ })).toHaveCount(0)
  await dialog.getByRole('button', { name: /起点/ }).click()
  await expect(button(page, '撤销')).toBeDisabled()
  await button(page, '查看 tile').click()
  await checkIcon(page, 'tile', '<rect', 'U+F002')
  await button(page, '重做').click()
  await checkIcon(page, 'tile1', '<rect', 'U+F002')
  await add(page, 'old', circle)
  await checkIcon(page, 'old', '<circle', 'U+F003')
})

test('撤销写入中断时本页保留改动，另一页重开的图形和历史位置一起回滚', async ({ page, context }) => {
  await page.goto('/')
  await add(page, 'tile')
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(circle)
  await button(page, '确认替换').click()
  await expect(page.getByText('已保存到本机')).toBeVisible()

  // 请求成功到事务完成之间中止这次写入。只从两页工作台观察结果。
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await button(page, '撤销').click()
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await checkIcon(page, 'tile', '<rect')
  await expect(button(page, '重做')).toBeEnabled()

  const reopened = await context.newPage()
  await reopened.goto(page.url())
  await button(reopened, '查看 tile').click()
  await checkIcon(reopened, 'tile', '<circle')
  await expect(button(reopened, '重做')).toBeDisabled()
  await button(reopened, '撤销').click()
  await checkIcon(reopened, 'tile', '<rect')
})

test('同一批入库的新增与按名称匹配替换一起撤销和重做', async ({ page }) => {
  await page.goto('/')
  await add(page, 'tile')
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(['tile.svg', 'dot.svg'].map(name => ({
    name, mimeType: 'image/svg+xml', buffer: Buffer.from(circle),
  })))
  await page.getByLabel('按名称匹配替换').check()
  await button(page, '确认入库').click()
  await expect(page.getByText(/新增 1.*替换 1/)).toBeVisible()
  await button(page, '撤销').click()
  await expect(page.getByText('1 枚图标')).toBeVisible()
  await button(page, '查看 tile').click()
  await checkIcon(page, 'tile', '<rect')
  await button(page, '重做').click()
  await checkIcon(page, 'tile', '<circle')
  await button(page, '查看 dot').click()
  await checkIcon(page, 'dot', '<circle', 'U+F002')
})
