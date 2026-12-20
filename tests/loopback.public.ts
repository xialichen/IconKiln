import { expect } from '@playwright/test'
import { configureModel, deliver, test } from './generation-service'

// 只有从公网访问本机服务才会触发 Edge 的本机网络权限检查。
test.use({ permissions: [] })
test('拒绝本机网络权限时没有请求到达本机服务，重新授权后由用户主动重试', async ({ page, service, context }) => {
  const origin = 'https://iconkiln.zcy946.workers.dev'
  await context.grantPermissions([], { origin })
  // 代理可能让正式来源的网络请求显示为回环地址。只对这次响应要求浏览器按公网来源检查。
  const response = await page.goto('/')
  expect(response?.ok()).toBe(true)
  await expect(page.getByRole('button', { name: '连接模型' })).toBeVisible()
  const headers = response!.headers()
  const documentBytes = await response!.body()
  await page.route(origin + '/', route => route.fulfill({
    status: 200, body: documentBytes,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': headers['content-security-policy'] + '; treat-as-public-address',
    },
  }), { times: 1 })
  await page.reload()
  await configureModel(page, service)
  const permission = () => page.evaluate(async () =>
    (await navigator.permissions.query({ name: 'loopback-network' as PermissionName })).state)
  expect(await permission()).toBe('denied')
  const panel = page.getByRole('region', { name: '候选区' })
  await page.getByRole('button', { name: '生成图标' }).click()
  const prompt = '画一个圆点'
  await panel.getByLabel('图标需求').fill(prompt)
  const generate = panel.getByRole('button', { name: '生成候选' })
  service.replies.push(deliver({ name: 'dot', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>' }))
  await generate.click()
  await expect(panel.getByRole('alert')).toContainText(/结果未知.*未自动重试.*本机权限/)
  await expect(panel.getByLabel('图标需求')).toHaveValue(prompt)
  expect(service.preflights).toHaveLength(0)
  expect(service.requests).toHaveLength(0)
  await context.grantPermissions(['local-network-access'], { origin })
  expect(await permission()).toBe('granted')
  expect(service.requests).toHaveLength(0)
  await generate.click()
  await expect(panel.getByRole('img', { name: '当前候选 dot' })).toBeVisible()
  expect(service.requests).toHaveLength(1)
})
