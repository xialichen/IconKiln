import { readdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('工作台可查主页面、SVG 和字体工具的第三方许可、版权与对应源码', async ({ page }) => {
  await page.goto('/')
  const link = page.getByRole('link', { name: '第三方许可' })
  await expect(link).toBeVisible()
  const [notices] = await Promise.all([page.waitForEvent('popup'), link.click()])
  const text = notices.locator('body')
  await expect(text).toContainText('图铸 · 第三方软件许可')
  await expect(text).toContainText('Copyright')
  await expect(text).toContainText('Cole Bemis')
  for (const name of ['react', 'lucide-react', 'css-tree', 'saxen', 'canvaskit-wasm', 'pyodide']) {
    await expect(text).toContainText(`https://registry.npmjs.org/${name}/-/${name}-`)
  }
  await expect(text).toContainText('Mozilla Public License Version 2.0')
  await expect(text).toContainText('https://github.com/pyodide/pyodide/archive/refs/tags/314.0.8.tar.gz')
  await expect(text).toContainText('https://pypi.org/project/fonttools/4.62.1/#files')
  await expect(text).toContainText('Copyright (c) 2017 Just van Rossum')
  await expect(text).toContainText('https://pypi.org/project/brotli/1.2.0/#files')
  await expect(text).toContainText('Copyright (c) 2009, 2010, 2013-2016 by the Brotli Authors.')
})

test('从项目列表进入工作台并刷新时，托管方只收到同源静态资源请求', async ({ page, baseURL }) => {
  const files = await readdir('dist', { recursive: true })
  const assets = new Set(['/', ...files.map(path => '/' + path.replaceAll('\\', '/'))])
  const requests: { url: URL, method: string, body: string | null }[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return
    requests.push({ url, method: request.method(), body: request.postData() })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('已保存')
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByRole('link', { name: '未命名项目' }).click()
  await expect(page.getByRole('heading', { name: '未命名项目' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '未命名项目' })).toBeVisible()
  expect(requests.length).toBeGreaterThan(1)
  for (const { url, method, body } of requests) {
    expect(method).toBe('GET')
    expect(body).toBeNull()
    expect(url.origin).toBe(baseURL)
    expect(assets.has(url.pathname + url.search), url.href).toBe(true)
  }
})
