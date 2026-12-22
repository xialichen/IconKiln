import { createServer } from 'node:http'
import { expect, test as base, type Page } from '@playwright/test'
import { listenForModelRequests } from './model-service'

const key = 'placeholder-for-model-test'
interface Service {
  address: string
  cancelled: number
  requests: {
    method: string | undefined
    url: string | undefined
    authenticated: boolean
    cookie: string | undefined
    referer: string | undefined
    body: string
  }[]
}

const test = base.extend<{ service: Service }>({
  service: async ({}, use) => {
    const requests: Service['requests'] = []
    let cancelled = 0
    const server = createServer(async (req, res) => {
      const { method, url, headers } = req
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push({
        method, url, authenticated: headers.authorization === `Bearer ${key}`,
        cookie: headers.cookie, referer: headers.referer, body,
      })
      if (url?.includes('/preflight/')) return res.writeHead(403).end()
      if (method === 'OPTIONS' || !url?.includes('/no-cors/')) res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      if (method === 'OPTIONS') return res.writeHead(204).end()
      if (url?.includes('/redirect/')) return res.writeHead(307, { Location: '/other' }).end()
      res.setHeader('Content-Type', 'application/json')
      const model = JSON.parse(body).model
      if (model === 'slow') {
        res.on('close', () => { cancelled++ })
        return
      }
      if (model === 'unauthorized') return res.writeHead(401).end(JSON.stringify({ error: { message: key } }))
      if (model === 'limited') return res.writeHead(429).end()
      if (model === 'not-chat') return res.end(JSON.stringify({ data: [] }))
      if (model === 'oversized') {
        res.write('{"choices":[{"message":{"role":"assistant","content":"')
        return res.end('A'.repeat(1024 * 1024) + '"}}]}')
      }
      if (model === 'refused') {
        return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', refusal: key } }] }))
      }
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }))
    })
    const address = await listenForModelRequests(server)
    try {
      await use({ address, requests, get cancelled() { return cancelled } })
    } finally {
      server.close()
      server.closeAllConnections()
    }
  },
})

async function configure(page: Page, address: string) {
  await page.goto('/')
  await page.getByRole('button', { name: '生成图标' }).click()
  await page.getByRole('region', { name: '候选区' }).getByRole('button', { name: '连接模型' }).click()
  const dialog = page.getByRole('dialog', { name: '模型连接' })
  await dialog.getByLabel('服务地址').fill(address)
  await dialog.getByLabel('模型名').fill('test-model')
  await dialog.getByLabel('API Key').fill(key)
  return dialog
}

test('确认接收方和费用后才测试连接，使用独立样本并记录本页发送结果', async ({ page, service }) => {
  await page.context().addCookies([{ url: service.address, name: 'site', value: 'private' }])
  const dialog = await configure(page, service.address)
  const endpoint = service.address + '/chat/completions'
  await expect(dialog).toContainText(endpoint)
  await expect(dialog).toContainText('test-model')
  await expect(dialog).toContainText('可能产生费用')
  expect(service.requests).toHaveLength(0)
  await dialog.getByRole('button', { name: '测试连接' }).click()
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  await expect(log).toContainText('连接成功')
  await expect(log).toContainText(endpoint)
  await expect(log).toContainText('test-model')
  await expect(log).toContainText('独立样本')
  await expect(log).not.toContainText(key)
  expect(service.requests.map(request => request.method)).toEqual(['OPTIONS', 'POST'])
  const { body, ...metadata } = service.requests[1]
  expect(metadata).toEqual({
    method: 'POST', url: '/v1/chat/completions', authenticated: true,
    cookie: undefined, referer: undefined,
  })
  expect(JSON.parse(body)).toEqual({
    model: 'test-model', messages: [{ role: 'user', content: '请只回复 OK。' }],
  })
})

test('限制公网明文地址，拒绝把凭据混入接收地址或模型名', async ({ page, service }) => {
  const dialog = await configure(page, 'http://127.0.0.1.example.invalid/v1')
  const submit = dialog.getByRole('button', { name: '测试连接' })
  await expect(submit).toBeDisabled()
  await expect(dialog).toContainText('HTTPS')
  for (const address of [
    `https://user:${key}@example.invalid/v1`,
    `${service.address}?api_key=${key}`, `${service.address}#${key}`, `${service.address}/${key}`,
  ]) {
    await dialog.getByLabel('服务地址').fill(address)
    await dialog.getByLabel('API Key').fill(key)
    await expect(submit).toBeDisabled()
    await expect(dialog).toContainText('密钥')
  }
  await dialog.getByLabel('服务地址').fill('https://example.invalid/v1/chat/completions')
  await dialog.getByLabel('API Key').fill(key)
  await expect(submit).toBeEnabled()
  await expect(dialog).toContainText('https://example.invalid/v1/chat/completions')
  await expect(dialog).not.toContainText('/chat/completions/chat/completions')
  await dialog.getByLabel('模型名').fill(key)
  await expect(submit).toBeDisabled()
  expect(service.requests).toHaveLength(0)
})

test('只记住地址与模型名，清除、切换地址、刷新和离开工作台均丢弃本页密钥', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const apiKey = dialog.getByLabel('API Key')
  const address = dialog.getByLabel('服务地址')
  const submit = dialog.getByRole('button', { name: '测试连接' })
  const open = page.getByRole('button', { name: '连接模型' })
  await dialog.getByRole('button', { name: '保存连接' }).click()
  await expect(dialog).toContainText('已保存')
  await page.keyboard.press('Escape')
  await open.click()
  await expect(submit).toBeEnabled()
  await dialog.getByRole('button', { name: '清除本页密钥' }).click()
  await expect(apiKey).toHaveValue('')
  await expect(submit).toBeDisabled()
  await apiKey.fill(key)
  await address.fill(service.address + '/other')
  await address.fill(service.address)
  await expect(apiKey).toHaveValue('')
  await apiKey.fill(key)
  await page.reload()
  await page.getByRole('button', { name: '生成图标' }).click()
  await open.click()
  await expect(apiKey).toHaveValue('')
  await expect(address).toHaveValue(service.address)
  await expect(dialog.getByLabel('模型名')).toHaveValue('test-model')
  await apiKey.fill(key)
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.goBack()
  await page.getByRole('button', { name: '生成图标' }).click()
  await open.click()
  await expect(apiKey).toHaveValue('')
  await apiKey.fill(key)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(apiKey).toHaveValue('')
  await expect(submit).toBeDisabled()
  expect(service.requests).toHaveLength(0)
  expect(JSON.stringify(await page.context().storageState({ indexedDB: true }))).not.toContain(key)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(key)
})

test('区分鉴权、限额、模型拒绝和无效结果，诊断信息不转述服务返回的密钥', async ({ page, service }) => {
  const diagnostics: string[] = []
  page.on('console', entry => diagnostics.push(entry.text()))
  page.on('pageerror', error => diagnostics.push(error.message))
  const dialog = await configure(page, service.address)
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  for (const [model, outcome] of [
    ['unauthorized', '认证失败'], ['limited', '额度'], ['refused', '模型拒绝'], ['not-chat', '格式'],
  ]) {
    await dialog.getByLabel('模型名').fill(model)
    await dialog.getByRole('button', { name: '测试连接' }).click()
    await expect(log).toContainText(outcome)
    await expect(log).toContainText(model)
  }
  await expect(log).not.toContainText('连接成功')
  await expect(dialog).not.toContainText(key)
  expect(diagnostics.join('\n')).not.toContain(key)
  expect(service.requests.filter(request => request.method === 'POST')).toHaveLength(4)
  expect(JSON.stringify(await page.context().storageState({ indexedDB: true }))).not.toContain(key)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(key)
})

test('预检被拒、响应被拦截和重定向均提示送达未知，不自动重发或改投', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  for (const [index, route] of ['preflight', 'no-cors', 'redirect'].entries()) {
    await dialog.getByLabel('服务地址').fill(`${service.address}/${route}`)
    await dialog.getByLabel('API Key').fill(key)
    await dialog.getByRole('button', { name: '测试连接' }).click()
    await expect(log.getByText(/无法确认.*送达/)).toHaveCount(index + 1)
    await expect(log).toContainText('跨域')
    await expect(log).toContainText('未自动重试')
  }
  expect(service.requests.filter(req => req.method === 'POST').map(req => req.url)).toEqual([
    '/v1/no-cors/chat/completions', '/v1/redirect/chat/completions',
  ])
  expect(service.requests.some(req => req.url === '/other')).toBe(false)
})

test('等待时能查看发送记录，超时中止，保留输入等待用户手动重试', async ({ page, service }) => {
  await page.clock.install()
  const dialog = await configure(page, service.address)
  await dialog.getByLabel('模型名').fill('slow')
  const submit = dialog.getByRole('button', { name: '测试连接' })
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  await submit.click()
  await expect.poll(() => service.requests.filter(req => req.method === 'POST').length).toBe(1)
  await expect(log).toContainText('正在测试')
  await expect(submit).toBeDisabled()
  await page.clock.fastForward(60_000)
  await expect(log).toContainText('超时')
  await expect(log).toContainText('结果未知')
  await expect(submit).toBeEnabled()
  await expect(dialog.getByLabel('模型名')).toHaveValue('slow')
  expect(service.requests.filter(req => req.method === 'POST')).toHaveLength(1)
  await expect.poll(() => service.cancelled).toBe(1)
})

test('清除密钥、切换连接或主动停止时取消在途请求', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  const actions = [
    () => dialog.getByRole('button', { name: '清除本页密钥' }).click(),
    () => dialog.getByLabel('服务地址').fill(service.address + '/new'),
    () => dialog.getByRole('button', { name: '停止测试' }).click(),
    () => dialog.getByLabel('模型名').fill('another-model'),
  ]
  await dialog.getByLabel('模型名').fill('slow')
  for (const [index, cancel] of actions.entries()) {
    await dialog.getByLabel('API Key').fill(key)
    await dialog.getByRole('button', { name: '测试连接' }).click()
    await expect.poll(() => service.requests.filter(req => req.method === 'POST').length).toBe(index + 1)
    await cancel()
    await expect.poll(() => service.cancelled).toBe(index + 1)
    await expect(log.getByText(/已停止.*结果未知/)).toHaveCount(index + 1)
  }
  await expect(log).not.toContainText('连接成功')
})

test('窄窗口也能核对完整接收方、网页凭据限制与测试记录', async ({ page, service }) => {
  await page.setViewportSize({ width: 520, height: 620 })
  const address = service.address + '/' + 'service-'.repeat(18)
  const dialog = await configure(page, address)
  await expect(dialog).toContainText('Chat Completions')
  await expect(dialog).toContainText('允许网页使用')
  await expect(dialog).toContainText('刷新')
  await expect(dialog).toContainText(address + '/chat/completions')
  await dialog.getByRole('button', { name: '测试连接' }).click()
  await expect(dialog.getByRole('region', { name: '本页发送记录' })).toContainText('连接成功')
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(page.getByRole('region', { name: '图标库' })).toBeVisible()
})

test('拒绝超大测试回复，正常的下一次测试不受影响', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const submit = dialog.getByRole('button', { name: '测试连接' })
  const log = dialog.getByRole('region', { name: '本页发送记录' })
  await dialog.getByLabel('模型名').fill('oversized')
  await submit.click()
  await expect(log).toContainText('过大')
  await expect(log).not.toContainText('连接成功')
  await dialog.getByLabel('模型名').fill('test-model')
  await submit.click()
  await expect(log).toContainText('连接成功')
  expect(service.requests.filter(request => request.method === 'POST')).toHaveLength(2)
})

test('误粘贴到地址的密钥不会在切换连接后被保存，格式错误的凭据不尝试发送', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const save = dialog.getByRole('button', { name: '保存连接' })
  const address = dialog.getByLabel('服务地址')
  const apiKey = dialog.getByLabel('API Key')
  await address.fill(service.address + '/' + key)
  await expect(save).toBeDisabled()
  await expect(apiKey).toHaveValue('')
  await expect(dialog).not.toContainText(key)
  await address.fill(service.address + '/' + key.replace('p', '%70'))
  await apiKey.fill(key)
  await expect(save).toBeDisabled()
  await address.fill(service.address)
  await apiKey.fill('含有无效字符')
  await expect(dialog.getByRole('button', { name: '测试连接' })).toBeDisabled()
  await expect(dialog).toContainText('未发送')
  expect(service.requests).toHaveLength(0)
})

test('直连 OpenAI 前提示普通密钥不适用于网页，仍可换用允许网页调用的兼容服务', async ({ page, service }) => {
  const dialog = await configure(page, service.address)
  const apiKey = dialog.getByLabel('API Key')
  for (const host of ['api.openai.com', 'API.OPENAI.COM.']) {
    await dialog.getByLabel('服务地址').fill(`https://${host}/v1`)
    await expect(dialog).toContainText('OpenAI 普通 API Key')
    await expect(apiKey).toHaveValue('')
    await expect(apiKey).toBeDisabled()
    await expect(dialog.getByRole('button', { name: '测试连接' })).toBeDisabled()
  }
  await dialog.getByLabel('服务地址').fill(service.address)
  await apiKey.fill(key)
  await dialog.getByRole('button', { name: '测试连接' }).click()
  await expect(dialog).toContainText('连接成功')
})
