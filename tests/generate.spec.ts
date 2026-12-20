import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { expect, test as base, type Page } from '@playwright/test'

const key = 'placeholder-for-generation-test'
const prompt = '用两种不同的风格画太阳'
const ring = { name: 'sun', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="black"/></svg>' }
const dot = { name: 'red', svg: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#ff3300"/></svg>' }

function deliver(...candidates: typeof dot[]) {
  return { content: JSON.stringify({ candidates }) }
}

interface Service {
  address: string
  cancelled: number
  requests: { url?: string; authenticated: boolean; body: string }[]
  replies: (object | 'no-cors')[]
}

const test = base.extend<{ service: Service }>({
  service: async ({}, use) => {
    const requests: Service['requests'] = []
    const replies: Service['replies'] = []
    let cancelled = 0
    const server = createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      if (req.method === 'OPTIONS') return res.writeHead(204).end()
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push({ url: req.url, authenticated: req.headers.authorization === 'Bearer ' + key, body })
      res.on('close', () => { if (!res.writableEnded) cancelled++ })
      const reply = replies.shift()
      if (!reply) return res.writeHead(401).end()
      if (reply === 'no-cors') {
        res.removeHeader('Access-Control-Allow-Origin')
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...await reply } }] }))
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('无法启动本地服务')
    try {
      await use({ address: 'http://127.0.0.1:' + address.port + '/v1', requests, replies, get cancelled() { return cancelled } })
    } finally {
      server.close()
      server.closeAllConnections()
    }
  },
})

async function start(page: Page, service: Service, requirement = prompt) {
  if (page.url() === 'about:blank') await page.goto('/')
  await page.getByRole('button', { name: '连接模型' }).click()
  const dialog = page.getByRole('dialog', { name: '模型连接' })
  await dialog.getByLabel('服务地址').fill(service.address)
  await dialog.getByLabel('模型名').fill('fixture-model')
  await dialog.getByLabel('API Key').fill(key)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page.getByRole('button', { name: '生成图标' }).click()
  const panel = page.getByRole('region', { name: '候选区' })
  await expect(panel).toContainText(service.address + '/chat/completions')
  await expect(panel).toContainText('fixture-model')
  await expect(panel).toContainText('仅本次任务')
  await panel.getByLabel('图标需求').fill(requirement)
  expect(service.requests).toHaveLength(0)
  await panel.getByRole('button', { name: '生成候选' }).click()
  return panel
}

test('空项目一句话直接交稿，检查后逐枚预览风格不同的候选，不改图标库', async ({ page, service }) => {
  service.replies.push(deliver(ring, { name: 'blank', svg: '<svg/>' }, dot))
  const panel = await start(page, service)
  const gallery = page.getByRole('region', { name: '图标库' })
  await expect(panel.getByRole('button', { name: '预览候选 red' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(2)
  await expect(panel).toContainText('空白')
  await panel.getByRole('button', { name: '预览候选 red' }).click()
  await panel.getByRole('button', { name: '72 px' }).click()
  const preview = panel.getByRole('img', { name: '当前候选 red' })
  await expect(preview).toHaveCSS('width', '72px')
  expect(decodeURIComponent(await preview.getAttribute('src') ?? '')).toContain('#ff3300')
  await expect(gallery).toContainText('0 枚图标')
  expect((await gallery.boundingBox())!.x).toBeLessThan((await panel.boundingBox())!.x)
  expect(service.requests).toHaveLength(1)
  const request = service.requests[0]
  expect(request).toMatchObject({ url: '/v1/chat/completions', authenticated: true })
  expect(request.body).not.toContain(key)
  expect(JSON.parse(request.body)).toMatchObject({
    model: 'fixture-model',
    messages: [{ role: 'system', content: expect.stringContaining('candidates') }, { role: 'user', content: prompt }],
  })
})

test('已有图标不随请求发出，勾选与预览独立，确认后新增同名图标并在重开时看到新旧两图', async ({ page, service }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles({
    name: 'red.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(ring.svg.replace('black', '#931548')),
  })
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const gallery = page.getByRole('region', { name: '图标库' })
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('U+F001')
  service.replies.push(deliver(ring, dot))
  const panel = await start(page, service)
  const choice = panel.getByRole('checkbox', { name: '勾选候选 red' })
  await choice.check()
  await expect(panel.getByRole('img', { name: '当前候选 sun' })).toBeVisible()
  expect(service.requests[0].body).not.toMatch(/#931548|U\+F001|未命名项目|\bred\b/)
  await panel.getByRole('button', { name: '收起候选' }).click()
  await expect(panel).toBeHidden()
  await expect(gallery).toContainText('1 枚图标')
  await page.getByRole('button', { name: /查看候选/ }).click()
  await expect(choice).toBeChecked()
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  await expect(panel).toContainText('已入库')
  await expect(choice).not.toBeChecked()
  await expect(choice).toBeDisabled()
  await expect(panel.getByRole('checkbox', { name: '勾选候选 sun' })).toBeEnabled()
  await expect(details).toContainText('U+F002')
  await expect(details.getByRole('heading')).toHaveText('red1')
  await expect(gallery.getByRole('checkbox', { name: '选中 red1' })).toBeChecked()
  await gallery.getByRole('button', { name: /导出设置/ }).click()
  await gallery.getByRole('radio', { name: '当前选中' }).check()
  await expect(gallery.getByRole('list', { name: '文件名预览' })).toContainText('red1.svg')
  await expect(gallery.getByRole('list', { name: '文件名预览' })).not.toContainText('red.svg')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByRole('link', { name: '未命名项目' }).click()
  await expect(gallery).toContainText('2 枚图标')
  for (const [name, color, code] of [['red1', '#ff3300', 'U+F002'], ['red', '#931548', 'U+F001']]) {
    await gallery.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    await expect(details).toContainText(code)
    expect(decodeURIComponent(await details.getByRole('img').getAttribute('src') ?? '')).toContain(color)
  }
  await page.getByRole('button', { name: '生成图标' }).click()
  await expect(panel.getByRole('checkbox', { name: /勾选候选/ })).toHaveCount(0)
  await expect(panel.getByLabel('图标需求')).toHaveValue('')
})

function tool(id: string, name: string, args: object) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
}

test('再生成一批沿用当前轮要求，使用最新连接和模型能力，各轮均可回看', async ({ page, service }) => {
  service.replies.push(deliver(ring), deliver(dot))
  const panel = await start(page, service)
  await expect(panel.getByRole('img', { name: '当前候选 sun' })).toBeVisible()
  const again = panel.getByRole('button', { name: '再生成一批' })
  await expect(again).toBeEnabled()
  await panel.getByLabel('图标需求').fill('尚未发送的修改')
  await panel.getByLabel('模型能力').selectOption({ label: '仅文本' })
  await page.getByRole('button', { name: '连接模型' }).click()
  const settings = page.getByRole('dialog', { name: '模型连接' })
  await settings.getByLabel('模型名').fill('other-model')
  await settings.getByRole('button', { name: '关闭' }).click()
  await again.click()
  await expect(panel.getByRole('img', { name: '当前候选 red' })).toBeVisible()
  expect(service.requests).toHaveLength(2)
  const retry = JSON.parse(service.requests[1].body)
  expect(retry.model).toBe('other-model')
  expect(retry).not.toHaveProperty('tools')
  expect(retry.messages).toEqual(JSON.parse(service.requests[0].body).messages)
  const rounds = panel.getByLabel('查看轮次')
  await rounds.selectOption({ label: '第 1 轮' })
  await expect(panel.getByRole('img', { name: '当前候选 sun' })).toBeVisible()
  await rounds.selectOption({ label: '第 2 轮' })
  await expect(panel.getByRole('img', { name: '当前候选 red' })).toBeVisible()
  await expect(page.getByRole('button', { name: '撤销' })).toBeDisabled()
})

test('继续修改只发送预览中的合格候选，保留勾选和同尺寸对照，再生成沿用修改起点', async ({ page, service }) => {
  const requirement = '把圆形改成方形'
  const square = { name: 'square', svg: '<svg viewBox="0 0 32 32"><rect width="20" height="20" fill="#2244ee"/></svg>' }
  service.replies.push(deliver(ring, { name: 'broken', svg: '<svg/>' }, dot), deliver(square), deliver(ring))
  const panel = await start(page, service)
  const checked = panel.getByRole('checkbox', { name: '勾选候选 sun' }).first()
  await checked.check()
  await panel.getByRole('button', { name: '预览候选 red' }).click()
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(2)
  const original = await panel.getByRole('img', { name: '当前候选 red' }).getAttribute('src')
  const edit = panel.getByRole('button', { name: '继续修改' })
  await expect(edit).toBeEnabled()
  await edit.click()
  await panel.getByLabel('图标需求').fill(requirement)
  expect(service.requests).toHaveLength(1)
  await panel.getByRole('button', { name: '生成候选' }).click()
  const preview = panel.getByRole('img', { name: '当前候选 square' })
  await expect(preview).toBeVisible()
  const origin = panel.getByRole('img', { name: '修改起点 red' })
  await expect(origin).toHaveAttribute('src', original!)
  await panel.getByRole('button', { name: '24 px' }).click()
  await expect(origin).toHaveCSS('width', '24px')
  await expect(preview).toHaveCSS('width', '24px')
  await expect(checked).toBeChecked()
  const editRequest = JSON.parse(service.requests[1].body)
  const message = editRequest.messages.at(-1).content
  expect(message).toContain(requirement)
  expect(message).toContain(decodeURIComponent(original!.slice(original!.indexOf(',') + 1)))
  expect(service.requests[1].body).not.toMatch(/sun|broken|black|不同的风格/)
  await panel.getByLabel('图标需求').fill('不应重放这个草稿')
  await panel.getByRole('button', { name: '再生成一批' }).click()
  await expect(panel.getByRole('img', { name: '当前候选 sun' })).toBeVisible()
  expect(service.requests).toHaveLength(3)
  expect(JSON.parse(service.requests[2].body).messages).toEqual(editRequest.messages)
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(4)
  await expect(page.getByRole('button', { name: '撤销' })).toBeDisabled()
})

test('跨轮勾选两枚同名候选，整批新增、撤销和重做，重开后图形和身份保留', async ({ page, service }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog', { name: '导入 SVG' })
  await dialog.getByLabel('选择文件').setInputFiles({
    name: 'red.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(ring.svg.replace('black', '#931548')),
  })
  await dialog.getByLabel('按名称匹配替换').check()
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const library = page.getByRole('region', { name: '图标库' })
  const selected = (name: string) => library.getByRole('checkbox', { name: '选中 ' + name, exact: true })
  await selected('red').check()
  service.replies.push(deliver(dot, ring), deliver({ ...dot, svg: dot.svg.replace('#ff3300', '#3399ee') }))
  const panel = await start(page, service)
  const choices = panel.getByRole('checkbox', { name: '勾选候选 red' })
  await choices.first().check()
  await panel.getByRole('button', { name: '再生成一批' }).click()
  await expect(choices).toHaveCount(2)
  await choices.last().check()
  const add = panel.getByRole('button', { name: '加入图标库（2）' })
  await expect(add).toBeEnabled()
  await panel.getByLabel('查看轮次').selectOption({ label: '第 1 轮' })
  await expect(choices.first()).toBeChecked()
  await expect(choices.last()).toBeChecked()
  await expect(library).toContainText('1 枚图标')
  await add.click()
  await expect(library).toContainText('3 枚图标')
  await expect(selected('red')).not.toBeChecked()
  await expect(selected('red1')).toBeChecked()
  await expect(selected('red2')).toBeChecked()
  await expect(panel.getByText('已入库', { exact: true })).toHaveCount(2)
  await expect(panel.getByRole('button', { name: '加入图标库（0）' })).toBeDisabled()
  for (const choice of await choices.all()) {
    await expect(choice).not.toBeChecked()
    await expect(choice).toBeDisabled()
  }
  await panel.getByRole('checkbox', { name: '勾选候选 sun' }).check()
  await expect(panel.getByRole('button', { name: '加入图标库（1）' })).toBeEnabled()
  await panel.getByRole('button', { name: '回到图标库' }).click()
  await expect(panel).toBeHidden()
  await expect(selected('red1')).toBeChecked()
  await expect(selected('red2')).toBeChecked()
  await library.getByRole('button', { name: '撤销' }).click()
  await expect(library).toContainText('1 枚图标')
  await library.getByRole('button', { name: '查看候选' }).click()
  await expect(choices.first()).toBeEnabled()
  await choices.first().check()
  await expect(add).toBeEnabled()
  await library.getByRole('button', { name: '重做' }).click()
  await expect(library).toContainText('3 枚图标')
  await expect(choices.first()).not.toBeChecked()
  await expect(choices.first()).toBeDisabled()
  await expect(panel.getByRole('button', { name: '加入图标库（1）' })).toBeEnabled()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  for (const [name, code, color] of [['red', 'U+F001', '#931548'], ['red1', 'U+F002', '#ff3300'], ['red2', 'U+F003', '#3399ee']]) {
    await library.getByRole('button', { name: '查看 ' + name, exact: true }).click()
    const details = library.getByRole('region', { name: '图标详情' })
    await expect(details).toContainText(code)
    expect(decodeURIComponent(await details.getByRole('img').getAttribute('src') ?? '')).toContain(color)
  }
  await page.getByRole('button', { name: '生成图标' }).click()
  await expect(panel.getByRole('checkbox')).toHaveCount(0)
  await page.getByRole('link', { name: '项目列表' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载项目备份' }).click()
  const backup = test.info().outputPath('batch.json')
  await (await download).saveAs(backup)
  const text = await readFile(backup, 'utf8')
  expect(text).not.toContain(prompt)
  expect(text).not.toContain('sun')
  const { icons, project, history } = JSON.parse(text)
  expect(history.nodes).toHaveLength(3)
  expect(icons).toHaveLength(3)
  expect(new Set(icons.map((icon: { id: string }) => icon.id)).size).toBe(3)
  expect(project.codepoints).toEqual({ [0xf001]: icons[0].id, [0xf002]: icons[1].id, [0xf003]: icons[2].id })
})

function calls(...tool_calls: ReturnType<typeof tool>[]) {
  return { content: null, tool_calls }
}

function delayedReply() {
  let finish!: (value: object) => void
  const reply = new Promise<object>(resolve => { finish = resolve })
  return { reply, finish }
}

test('窄窗口中停止生成会中止请求，保留已交付的候选和选择，忽略迟到的交稿与试画', async ({ page, service }) => {
  await page.setViewportSize({ width: 520, height: 620 })
  const late = delayedReply()
  service.replies.push(calls(tool('ready', 'deliver_candidates', { candidates: [ring] })), late.reply)
  const panel = await start(page, service)
  await expect.poll(() => service.requests.length).toBe(2)
  const choice = panel.getByRole('checkbox', { name: '勾选候选 sun' })
  await choice.check()
  const stop = panel.getByRole('button', { name: '停止生成' })
  await expect(stop).toBeVisible()
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await stop.click()
  await expect.poll(() => service.cancelled).toBe(1)
  late.finish(calls(tool('late', 'deliver_candidates', { candidates: [dot] }), tool('draw', 'render_svg', { svg: dot.svg, size: 24 })))
  await expect(panel.getByRole('alert')).toContainText(/已停止.*结果未知.*无法收回/)
  await expect(panel.getByLabel('图标需求')).toHaveValue(prompt)
  await expect(panel.getByRole('button', { name: '生成候选' })).toBeEnabled()
  await expect(choice).toBeChecked()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('sun')
  await expect(details).toContainText('U+F001')
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(1)
  expect(service.requests).toHaveLength(2)
})

test('更换连接、确认清空和离开项目均中止旧请求，迟到回复不进入新任务或项目', async ({ page, service }) => {
  const changed = delayedReply()
  const cleared = delayedReply()
  const left = delayedReply()
  service.replies.push(
    calls(tool('ready', 'deliver_candidates', { candidates: [ring] })),
    changed.reply, cleared.reply, left.reply,
  )
  const panel = await start(page, service)
  const submit = panel.getByRole('button', { name: '生成候选' })
  await expect.poll(() => service.requests.length).toBe(2)
  await page.getByRole('button', { name: '连接模型' }).click()
  const settings = page.getByRole('dialog', { name: '模型连接' })
  await settings.getByLabel('模型名').fill('other-model')
  await settings.getByRole('button', { name: '关闭' }).click()
  await expect.poll(() => service.cancelled).toBe(1)
  await expect(panel.getByRole('alert')).toContainText(/连接.*已停止.*结果未知/)
  await expect(panel.getByRole('button', { name: '预览候选 sun' })).toBeVisible()
  expect(service.requests).toHaveLength(2)
  await submit.click()
  await expect.poll(() => service.requests.length).toBe(3)
  changed.finish(deliver(dot))
  await panel.getByRole('button', { name: '清空候选' }).click()
  const confirm = page.getByRole('dialog', { name: /清空/ })
  await expect(confirm).toContainText('停止')
  await confirm.getByRole('button', { name: '确认清空' }).click()
  await expect.poll(() => service.cancelled).toBe(2)

  const open = page.getByRole('button', { name: '生成图标' })
  await open.click()
  cleared.finish(deliver(dot))
  await panel.getByLabel('图标需求').fill('画月亮')
  await submit.click()
  await expect.poll(() => service.requests.length).toBe(4)
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(0)
  await page.getByRole('link', { name: '项目列表' }).click()
  await expect.poll(() => service.cancelled).toBe(3)
  await page.getByRole('button', { name: '新建项目' }).click()
  await page.getByLabel('项目名称').fill('另一个项目')
  await page.getByRole('button', { name: '创建项目' }).click()
  left.finish(deliver(dot))
  await open.click()
  await expect(panel.getByLabel('图标需求')).toHaveValue('')
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(0)
  await expect(page.getByText('0 枚图标')).toBeVisible()
  expect(service.requests.map(request => JSON.parse(request.body).model)).toEqual([
    'fixture-model', 'fixture-model', 'other-model', 'other-model',
  ])
})

test('收到回复后在本地检查期间停止，未检查的交稿和后续试画都不继续', async ({ page, service }) => {
  const queued = Array.from({ length: 64 }, (_, i) => ({ ...dot, name: 'batch-' + i }))
  service.replies.push(
    calls(
      tool('ready', 'deliver_candidates', { candidates: [ring] }),
      tool('batch', 'deliver_candidates', { candidates: queued }),
      tool('draw', 'render_svg', { svg: dot.svg, size: 24 }),
    ),
    deliver({ ...ring, name: 'retry' }),
  )
  const panel = await start(page, service)
  await expect(panel.getByRole('button', { name: '预览候选 sun' })).toBeVisible()
  await panel.getByRole('button', { name: '停止生成' }).click()
  const feedback = panel.getByRole('alert')
  await expect(feedback).toContainText(/已停止.*后续请求未发送/)
  await expect(feedback).not.toContainText('结果未知')
  const previews = panel.getByRole('button', { name: /预览候选/ })
  const count = await previews.count()
  expect(count).toBeGreaterThanOrEqual(1)
  expect(count).toBeLessThan(65)
  expect(service.requests).toHaveLength(1)
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect(panel.getByRole('button', { name: '预览候选 retry' })).toBeVisible()
  await expect(previews).toHaveCount(count + 1)
  expect(service.requests).toHaveLength(2)
  expect(service.requests[1].body).not.toContain('data:image')
})

test('请求四枚时两枚合格、一枚空白，最后一次回复超时，保留可用候选并分别说明失败', async ({ page, service }) => {
  await page.clock.install()
  const late = delayedReply()
  const requirement = '画四枚不同风格的太阳'
  service.replies.push(
    calls(tool('batch', 'deliver_candidates', { candidates: [ring, { name: 'blank', svg: '<svg/>' }, dot] })),
    late.reply,
  )
  const panel = await start(page, service, requirement)
  await expect.poll(() => service.requests.length).toBe(2)
  const previews = panel.getByRole('button', { name: /预览候选/ })
  await expect(previews).toHaveCount(2)
  await page.clock.fastForward(121_000)
  const feedback = panel.getByRole('alert')
  await expect(feedback).toContainText(/blank.*空白/)
  await expect(feedback).toContainText(/超时.*结果未知.*未自动重试/)
  await expect.poll(() => service.cancelled).toBe(1)
  late.finish(deliver({ ...dot, name: 'late' }))
  await expect(panel.getByLabel('图标需求')).toHaveValue(requirement)
  await expect(panel.getByRole('button', { name: '生成候选' })).toBeEnabled()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  for (const [name, code] of [['sun', 'U+F001'], ['red', 'U+F002']]) {
    await panel.getByRole('checkbox', { name: '勾选候选 ' + name }).check()
    await panel.getByRole('button', { name: '加入图标库（1）' }).click()
    await expect(page.getByRole('region', { name: '图标详情' })).toContainText(code)
  }
  await expect(previews).toHaveCount(2)
  expect(service.requests).toHaveLength(2)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 枚图标')).toBeVisible()
})

test('模型按需反复试画，收到指定尺寸与颜色的图像，试画本身不进入候选区', async ({ page, service }) => {
  const draft = (id: string, svg: string, size: number) => calls(tool(id, 'render_svg', { svg, size }))
  const blue = dot.svg.replace('#ff3300', '#3366ff')
  service.replies.push(draft('a', dot.svg, 24), draft('b', blue, 24), draft('c', blue, 72), deliver(ring))
  const panel = await start(page, service)
  await expect(panel.getByRole('button', { name: '预览候选 sun' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(1)
  await expect(page.getByText('0 枚图标')).toBeVisible()
  expect(service.requests).toHaveLength(4)
  for (const [i, request] of service.requests.entries()) {
    expect(request).toMatchObject({ url: '/v1/chat/completions', authenticated: true })
    const { model, messages, tools } = JSON.parse(request.body)
    expect(model).toBe('fixture-model')
    expect(tools).toContainEqual(expect.objectContaining({ type: 'function', function: expect.objectContaining({ name: 'render_svg' }) }))
    expect(request.body).not.toContain(key)
    if (i === 0) continue
    expect(messages.at(-2)).toMatchObject({ role: 'tool', tool_call_id: 'abc'[i - 1] })
    const images = messages.at(-1).content.filter((part: { type: string }) => part.type === 'image_url')
    expect(images).toHaveLength(1)
    const url = images[0].image_url.url
    expect(url).toMatch(/^data:image\/png;base64,/)
    const [width, height, ...pixel] = await page.evaluate(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return [image.width, image.height, ...ctx.getImageData(image.width / 2, image.height / 2, 1, 1).data]
    }, url)
    expect([width, height]).toEqual(i === 3 ? [72, 72] : [24, 24])
    expect(pixel).toEqual(i === 1 ? [255, 51, 0, 255] : [51, 102, 255, 255])
  }
})

test('先交付的候选可以立即查看，后续同名交稿只会追加，未通过检查的试画不回传预览', async ({ page, service }) => {
  let finish!: (value: object) => void
  const final = new Promise<object>(resolve => { finish = resolve })
  const invalid = '<svg viewBox="0 0 8 8"><script>alert(1)</script></svg>'
  const same = { name: 'sun', svg: dot.svg }
  service.replies.push(
    calls(tool('first', 'deliver_candidates', { candidates: [ring] })),
    calls(tool('bad', 'render_svg', { svg: invalid, size: 16 }), tool('too-big', 'render_svg', { svg: dot.svg, size: 99000 })),
    final,
  )
  const panel = await start(page, service)
  await expect.poll(() => service.requests.length).toBe(3)
  await expect(panel.getByRole('img', { name: '当前候选 sun' })).toBeVisible()
  expect(service.requests[2].body).not.toContain('data:image')
  const first = panel.getByRole('img', { name: '当前候选 sun' })
  const original = await first.getAttribute('src')
  expect(decodeURIComponent(original!)).toContain('stroke="black"')
  await panel.getByRole('checkbox', { name: '勾选候选 sun' }).check()
  finish(deliver(same))
  const previews = panel.getByRole('button', { name: '预览候选 sun' })
  await expect(previews).toHaveCount(2)
  await previews.last().click()
  expect(decodeURIComponent(await first.getAttribute('src') ?? '')).toContain('#ff3300')
  await previews.first().click()
  await expect(first).toHaveAttribute('src', original!)
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details.getByRole('img')).toHaveAttribute('src', original!)
  await expect(details).toContainText('U+F001')
})

test('提示临时候选的期限，取消清空保留选择，主动清空、刷新或离开后只保留已入库的图标', async ({ page, service }) => {
  service.replies.push(deliver(ring, dot), deliver(dot))
  const panel = await start(page, service)
  await expect(panel).toContainText('未入库的候选仅在当前页面保留')
  await expect(panel).toContainText('刷新')
  await expect(panel).toContainText('离开')
  await panel.getByRole('checkbox', { name: '勾选候选 sun' }).check()
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const choice = panel.getByRole('checkbox', { name: '勾选候选 red' })
  await choice.check()
  const clear = panel.getByRole('button', { name: '清空候选' })
  await clear.click()
  const dialog = page.getByRole('dialog', { name: /清空/ })
  await expect(dialog).toContainText('已入库')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(choice).toBeChecked()
  await clear.click()
  await dialog.getByRole('button', { name: '确认清空' }).click()
  await expect(panel).toBeHidden()
  const open = page.getByRole('button', { name: '生成图标' })
  await open.click()
  const input = panel.getByLabel('图标需求')
  await expect(input).toHaveValue('')
  await expect(choice).toHaveCount(0)
  await input.fill('再画一个')
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect(choice).toBeVisible()
  await page.reload()
  await open.click()
  await expect(input).toHaveValue('')
  await expect(choice).toHaveCount(0)
  await expect(page.getByText('1 枚图标')).toBeVisible()
  await page.getByRole('button', { name: '查看 sun' }).click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F001')
  await input.fill('这段文字只留在本页')
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.goBack()
  await open.click()
  await expect(input).toHaveValue('')
})

test('未配置或服务失败时指出原因，保留输入和手工操作，可关闭工具再主动请求文字交稿', async ({ page, service }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '生成图标' }).click()
  const panel = page.getByRole('region', { name: '候选区' })
  const submit = panel.getByRole('button', { name: '生成候选' })
  await expect(panel).toContainText('请先连接模型')
  const promptField = panel.getByLabel('图标需求')
  await promptField.fill(prompt)
  await expect(submit).toBeDisabled()
  await panel.getByRole('button', { name: '配置连接' }).click()
  const dialog = page.getByRole('dialog', { name: '模型连接' })
  await dialog.getByLabel('服务地址').fill(service.address)
  await dialog.getByLabel('模型名').fill('fixture-model')
  await dialog.getByLabel('API Key').fill(key)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await submit.click()
  await expect(panel.getByRole('alert')).toContainText('认证失败')
  await expect(promptField).toHaveValue(prompt)
  expect(service.requests).toHaveLength(1)
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const manual = page.getByRole('dialog', { name: '导入 SVG' })
  await manual.getByLabel('SVG 源码').fill(dot.svg)
  await manual.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('1 枚图标')).toBeVisible()
  await panel.getByLabel('模型能力').selectOption({ label: '仅文本' })
  await expect(panel).toContainText('不使用工具')
  expect(service.requests).toHaveLength(1)
  service.replies.push(deliver(ring))
  await submit.click()
  await expect(panel.getByRole('button', { name: '预览候选 sun' })).toBeVisible()
  expect(service.requests).toHaveLength(2)
  expect(JSON.parse(service.requests[1].body)).not.toHaveProperty('tools')
  expect(service.requests[1].body).not.toContain('#ff3300')
})

test('区分未发送、模型拒绝和结果未知，保留输入与旧候选，手工维护后能主动重试', async ({ page, service }) => {
  service.replies.push(deliver(ring), { refusal: 'refused' }, 'no-cors', deliver(dot))
  const panel = await start(page, service)
  const previous = panel.getByRole('button', { name: '预览候选 sun' })
  await expect(previous).toBeVisible()
  const input = panel.getByLabel('图标需求')
  const submit = panel.getByRole('button', { name: '生成候选' })
  const feedback = panel.getByRole('alert')
  await input.fill('请画' + key)
  await submit.click()
  await expect(feedback).toContainText('未发送')
  expect(service.requests).toHaveLength(1)
  await input.fill('再画一枚红色的太阳')
  await submit.click()
  await expect(feedback).toContainText('模型拒绝')
  await expect(feedback).not.toContainText('结果未知')
  expect(service.requests).toHaveLength(2)
  await submit.click()
  await expect(feedback).toContainText(/结果未知.*未自动重试.*跨域/)
  await expect(input).toHaveValue('再画一枚红色的太阳')
  await expect(previous).toBeVisible()

  await page.getByRole('button', { name: '导入 SVG' }).click()
  const manual = page.getByRole('dialog', { name: '导入 SVG' })
  await manual.getByLabel('SVG 源码').fill(dot.svg)
  await manual.getByRole('button', { name: '确认入库' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await details.getByRole('button', { name: '改名' }).click()
  await details.getByLabel('图标名称').fill('manual')
  await details.getByRole('button', { name: '确认改名' }).click()
  await expect(details.getByRole('heading')).toHaveText('manual')
  await expect(details).toContainText('U+F001')
  expect(service.requests).toHaveLength(3)

  await submit.click()
  await expect(panel.getByRole('button', { name: '预览候选 red' })).toBeVisible()
  await expect(previous).toBeVisible()
  expect(service.requests).toHaveLength(4)
  for (const request of service.requests) {
    expect(request.url).toBe('/v1/chat/completions')
    expect(JSON.parse(request.body).model).toBe('fixture-model')
    expect(request.body).not.toContain(key)
  }
})

test('同一次任务中连续索取相同试画时停止发送，已交付的候选仍可采用', async ({ page, service }) => {
  const draw = (id: string) => tool(id, 'render_svg', { svg: ring.svg, size: 24 })
  service.replies.push(
    calls(tool('ready', 'deliver_candidates', { candidates: [dot] }), draw('a')),
    calls(draw('b')),
    deliver(ring),
  )
  const panel = await start(page, service)
  await expect(panel.getByRole('alert')).toContainText('重复')
  expect(service.requests).toHaveLength(2)
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(1)
  await panel.getByRole('checkbox', { name: '勾选候选 red' }).check()
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('red')
})
