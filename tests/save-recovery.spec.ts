import { openExport } from './fixtures/delivery'
import { readFile, stat } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import type { BackupFile } from '../src/projects/backup'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function add(page: Page, names: string[]) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(names.map(name => ({
    name: name + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg viewBox="0 0 24 24"><rect width="18" height="18"/></svg>'),
  })))
  await button(page, '确认入库').click()
}

const first29 = Array.from({ length: 29 }, (_, i) => 'icon' + (i + 1))

async function failLastWrite(page: Page) {
  await page.goto('/')
  await add(page, first29)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  // 仅中止下一笔真实事务，模拟请求成功、提交失败。
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      IDBObjectStore.prototype.put = put
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await add(page, ['last'])
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await expect(page.getByText('30 枚图标')).toBeVisible()
  await expect(button(page, '查看 last')).toBeVisible()
  const other = await page.context().newPage()
  await other.goto(page.url())
  await expect(other.getByText('29 枚图标')).toBeVisible()
  await expect(button(other, '查看 last')).toHaveCount(0)
  return other
}

test('第 30 枚入库时写入失败，重试后重开保留全部图标', async ({ page }) => {
  const other = await failLastWrite(page)
  const retry = button(page, '重试保存')
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await expect(retry).toHaveCount(0)
  await other.reload()
  await expect(other.getByText('30 枚图标')).toBeVisible()
  await expect(button(other, '查看 last')).toBeVisible()
  await button(other, '撤销').click()
  await expect(other.getByText('29 枚图标')).toBeVisible()
})

async function restrict(page: Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('allowed')) return
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = () => { throw new DOMException('存储受限', 'SecurityError') }
    window.addEventListener('allow-storage', () => {
      IDBFactory.prototype.open = open
      sessionStorage.setItem('allowed', '1')
    })
  })
}

test('启动时无法读取存储，说明风险并让用户重试打开原项目', async ({ page }) => {
  await page.goto('/')
  await add(page, ['home'])
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const original = page.url()
  await restrict(page)
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('无法读取本机项目')
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(button(page, '导入 SVG')).toHaveCount(0)
  await expect(button(page, '重试')).toBeEnabled()
  await expect(button(page, '进入临时模式')).toBeEnabled()
  await expect(page.getByRole('alert')).toContainText(/刷新.*丢失/)
  await page.evaluate(() => window.dispatchEvent(new Event('allow-storage')))
  await button(page, '重试').click()
  await expect(button(page, '查看 home')).toBeVisible()
  await expect(page).toHaveURL(original)
  await expect(page.getByText('已保存到本机')).toBeVisible()
})

async function download(page: Page, action: string, file: string) {
  const trigger = button(page, action)
  await expect(trigger).toBeEnabled()
  const pending = page.waitForEvent('download')
  await trigger.click()
  const path = test.info().outputPath(file)
  await (await pending).saveAs(path)
  return path
}

async function cancelLeave(page: Page) {
  const leaving = page.waitForEvent('dialog', { timeout: 3000 })
  await page.close({ runBeforeUnload: true })
  const dialog = await leaving
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
}

test('保存失败时备份本页 30 枚并恢复为独立项目，本机原项目仍为 29 枚', async ({ page }) => {
  const other = await failLastWrite(page)
  await expect(page.getByText(/强制关闭.*丢失/)).toBeVisible()
  const path = await download(page, '下载项目备份', 'unsaved.json')
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  expect(data.project.order.map(index => data.icons[index].name)).toEqual([...first29, 'last'])
  await expect(page.getByText(/已发起下载.*核对文件/)).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await expect(page.getByText('已保存到本机')).toHaveCount(0)
  await cancelLeave(page)

  await other.goto('/')
  await other.getByLabel('选择项目备份').setInputFiles(path)
  await expect(other.getByRole('row', { name: /恢复副本/ })).toContainText('30 枚图标')
  await other.reload()
  await expect(other.getByRole('row', { name: /未命名项目 29 枚/ })).toBeVisible()
  await other.getByRole('link', { name: /恢复副本/ }).click()
  await expect(other).not.toHaveURL(page.url())
  await expect(other.getByText('30 枚图标')).toBeVisible()
  await button(other, '查看 last').click()
  await expect(other.getByText('U+F01E')).toBeVisible()
  await button(other, '撤销').click()
  await expect(other.getByText('29 枚图标')).toBeVisible()
})

test('主动进入临时模式后可编辑、导出与备份，存储恢复后只从备份另建', async ({ page, context }) => {
  const normal = await context.newPage()
  await normal.goto('/')
  await add(normal, ['home'])
  await expect(normal.getByText('已保存到本机')).toBeVisible()
  const original = normal.url()
  await restrict(page)
  await page.goto('/')
  await expect(page.getByRole('table')).toHaveCount(0)
  await button(page, '进入临时模式').click()
  const warning = page.getByRole('alert')
  await expect(warning).toContainText(/临时模式.*刷新.*丢失.*项目备份/)
  await expect(button(page, '导入 SVG')).toBeEnabled()
  await add(page, ['draft'])
  await button(page, '查看 draft').click()
  await button(page, '改名').click()
  await page.getByLabel('图标名称').fill('mail')
  await button(page, '确认改名').click()
  await openExport(page)
  const zip = await download(page, '导出 SVG ZIP', 'temporary.zip')
  const files = unzipSync(await readFile(zip))
  expect(Object.keys(files).sort()).toEqual(['icons.json', 'mail.svg'])
  expect(strFromU8(files['mail.svg'])).toContain('<rect')
  const backup = await download(page, '下载项目备份', 'temporary.json')
  await expect(page.getByText(/已发起下载.*核对文件/)).toBeVisible()
  await expect(warning).toContainText(/刷新.*丢失/)
  await cancelLeave(page)

  await page.evaluate(() => window.dispatchEvent(new Event('allow-storage')))
  await button(page, '标记 mail').click()
  await expect(button(page, '标记 mail')).toHaveAttribute('aria-pressed', 'true')
  await expect(warning).toContainText(/刷新.*丢失/)
  await expect(page.getByText('已保存到本机')).toHaveCount(0)
  await normal.goto('/')
  await expect(normal.getByRole('table').getByRole('link')).toHaveText(['未命名项目'])
  await normal.getByLabel('选择项目备份').setInputFiles(backup)
  await normal.getByRole('link', { name: '临时项目' }).click()
  await expect(normal).not.toHaveURL(original)
  await expect(button(normal, '标记 mail')).toHaveAttribute('aria-pressed', 'false')
  await button(normal, '撤销').click()
  await expect(button(normal, '查看 draft')).toBeVisible()
  await expect(normal.getByText('已保存到本机')).toBeVisible()
  await normal.goto(original)
  await expect(normal.getByText('1 枚图标')).toBeVisible()
  await expect(button(normal, '查看 home')).toBeVisible()
})

async function dropLargeIcons(page: Page, count: number) {
  // 用 SVG 文字中的空白构造大文件，不增加节点、路径或绘制像素。
  const dataTransfer = await page.evaluateHandle(n => {
    const transfer = new DataTransfer()
    const shape = '<svg viewBox="0 0 24 24"><rect width="18" height="18"/><text>' +
      '\t'.repeat(416 * 1024) + '</text></svg>'
    for (let i = 0; i < n; i++) transfer.items.add(new File([shape], 'icon' + i + '.svg'))
    return transfer
  }, count)
  await page.getByRole('region', { name: '图标库' }).dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
  await button(page, '确认入库').click({ timeout: 60_000 })
}

test('临时模式超过 98 MiB 的项目备份可完整恢复', async ({ page, context }) => {
  test.setTimeout(120_000)
  await restrict(page)
  await page.goto('/')
  await button(page, '进入临时模式').click()
  await dropLargeIcons(page, 122)
  await expect(page.getByText('122 枚图标', { exact: true })).toBeVisible()
  const path = await download(page, '下载项目备份', 'large.json')
  expect((await stat(path)).size).toBeGreaterThan(98 * 1024 * 1024)
  const normal = await context.newPage()
  await normal.goto('/')
  await normal.getByRole('link', { name: '项目列表' }).click()
  await normal.getByLabel('选择项目备份').setInputFiles(path)
  await expect(normal.getByRole('row', { name: /临时项目/ })).toContainText('122 枚图标', { timeout: 20_000 })
})

test('保存失败的项目超出恢复预算时不下载残缺文件，保留本页图标和历史', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await add(page, ['home'])
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await dropLargeIcons(page, 158)
  await expect(page.getByText('159 枚图标', { exact: true })).toBeVisible()
  const downloads: string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await button(page, '下载项目备份').click()
  await expect(page.getByText(/未下载.*128 MiB/)).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await button(page, '撤销').click()
  await expect(page.getByText('1 枚图标', { exact: true })).toBeVisible()
  await button(page, '重做').click()
  await expect(button(page, '查看 icon157')).toBeVisible()
  expect(downloads).toEqual([])
})

test('失败后再编辑会更新备份提示，重试不会覆盖另一页的新版本', async ({ page }) => {
  const other = await failLastWrite(page)
  await download(page, '下载项目备份', 'before-mark.json')
  await expect(page.getByText(/已发起下载/)).toBeVisible()
  await button(page, '标记 last').click()
  await expect(page.getByText(/已发起下载/)).toHaveCount(0)
  await expect(page.getByText(/此版本.*未发起备份/)).toBeVisible()
  await add(other, ['newer'])
  await expect(other.getByText('已保存到本机')).toBeVisible()
  await button(page, '重试保存').click()
  await expect(page.getByRole('alert')).toContainText('版本冲突')
  await expect(button(page, '重试保存')).toHaveCount(0)
  const path = await download(page, '下载项目备份', 'after-mark.json')
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  expect(data.icons[data.project.order[29]]).toMatchObject({ name: 'last', markSetIds: ['default'] })
  await other.reload()
  await expect(button(other, '查看 newer')).toBeVisible()
  await expect(button(other, '查看 last')).toHaveCount(0)
})
