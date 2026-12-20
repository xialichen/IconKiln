import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from '@playwright/test'

test('首次进入空项目，刷新和重启 Edge 后仍能从列表打开同一项目', async ({ baseURL }) => {
  const profile = await mkdtemp(join(tmpdir(), 'iconkiln-edge-'))
  const openEdge = () => chromium.launchPersistentContext(profile, {
    channel: 'msedge', baseURL, locale: 'zh-CN',
  })

  let context = await openEdge()
  try {
    const page = await context.newPage()
    await page.goto('/')
    const project = page.getByRole('heading', { name: '未命名项目' })
    await expect(project).toBeVisible()
    const risk = page.getByRole('contentinfo')
    await expect(risk).toContainText(/更换设备.*浏览器.*清除站点数据.*隐私.*项目备份/)
    await expect(page.getByText('0 枚图标')).toBeVisible()
    await expect(page.getByRole('status')).toContainText('已保存')
    const projectURL = page.url()

    await page.reload()
    await expect(project).toBeVisible()
    await expect(page).toHaveURL(projectURL)
    await page.getByRole('link', { name: '项目列表' }).click()
    await expect(page.getByRole('heading', { name: '项目列表' })).toBeVisible()
    await expect(risk).toContainText(/清除站点数据.*项目备份/)
    const row = page.getByRole('row', { name: /未命名项目/ })
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('0 枚图标')
    await expect(row.getByRole('time')).toHaveText(/\d{4}.*\d{2}:\d{2}/)

    await context.close()
    context = await openEdge()
    const home = await context.newPage()
    await home.goto('/')
    await expect(home.getByRole('heading', { name: '项目列表' })).toBeVisible()
    await home.getByRole('link', { name: '未命名项目' }).click()
    await expect(home).toHaveURL(projectURL)
    await expect(home.getByRole('heading', { name: '未命名项目' })).toBeVisible()
    await expect(home.getByRole('status')).toContainText('已保存')
  } finally {
    await context.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('首次写入请求成功后仍显示保存中，事务回滚后可重试创建原项目', async ({ page }) => {
  // 让真实的 IndexedDB 事务保持活动，直到测试要求中止。
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      IDBObjectStore.prototype.add = add
      const request = add.apply(this, args)
      let abort = false
      window.addEventListener('abort-save', () => { abort = true }, { once: true })
      request.addEventListener('success', () => {
        const hold = () => {
          if (abort) this.transaction.abort()
          else this.count().onsuccess = hold
        }
        hold()
      })
      return request
    }
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('保存中')
  await page.evaluate(() => window.dispatchEvent(new Event('abort-save')))
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await expect(page.getByText(/已保存/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '未命名项目' })).toBeVisible()
  const retry = page.getByRole('button', { name: '重试保存' })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await expect(page).toHaveURL(/#project=.+/)
  await page.reload()
  await expect(page.getByRole('heading', { name: '未命名项目' })).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['未命名项目'])
})
