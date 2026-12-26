import { readFile, writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { home, local, organizeHome } from './fixtures/iconMetadata'
import { importSvgFiles } from './fixtures/importSvg'
import { calls, configureModel, delayedReply, deliver, key, test, tool, type Service } from './generation-service'

async function openPanel(page: Page) {
  await page.getByRole('button', { name: '生成图标' }).click()
  const panel = page.getByRole('region', { name: '候选区' })
  await panel.getByLabel('模型与权限').click()
  return panel
}

test('授权只记住当前项目和连接，切换后隔离，项目备份与恢复副本不携带授权', async ({ page, service }) => {
  await configureModel(page, service)
  const panel = await openPanel(page)
  const allow = panel.getByRole('button', { name: '允许按需查阅当前项目图标库' })
  const revoke = panel.getByRole('button', { name: '撤回查库授权' })
  await expect(panel).toContainText(service.address + '/chat/completions')
  await expect(panel).toContainText('fixture-model')
  await expect(panel).toContainText('仅本次任务')
  await expect(allow).toBeVisible()
  await allow.click()
  await expect(revoke).toBeVisible()

  async function change(address: string, model: string) {
    await page.getByRole('button', { name: '连接模型' }).click()
    const dialog = page.getByRole('dialog', { name: '模型连接' })
    await dialog.getByLabel('服务地址').fill(address)
    await dialog.getByLabel('模型名').fill(model)
    await dialog.getByRole('button', { name: '保存连接' }).click()
    await dialog.getByRole('button', { name: '关闭' }).click()
  }
  await change(service.address, 'other-model')
  await expect(allow).toBeVisible()
  await change(service.address + '/other', 'fixture-model')
  await expect(allow).toBeVisible()
  await change(service.address, 'fixture-model')
  await expect(revoke).toBeVisible()
  await page.reload()
  await openPanel(page)
  await expect(revoke).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载项目备份' }).click()
  const backup = test.info().outputPath('project.json')
  await (await download).saveAs(backup)
  const text = await readFile(backup, 'utf8')
  for (const value of [key, service.address, 'fixture-model']) expect(text).not.toContain(value)
  await page.getByLabel('选择项目备份').setInputFiles(backup)
  await page.getByRole('link', { name: /恢复副本/ }).click()
  await openPanel(page)
  await expect(allow).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByRole('link', { name: '未命名项目', exact: true }).click()
  await openPanel(page)
  await revoke.click()
  await expect(panel).toContainText(/已撤回.*无法收回/)
  await page.reload()
  await openPanel(page)
  await expect(allow).toBeVisible()
  expect(service.requests).toHaveLength(0)
})

const marker = { name: 'brandMark', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="#336699"/></svg>' }
const privateIcon = { name: 'untouched', svg: marker.svg.replace('#336699', '#945628') }
const final = { name: 'proposal', svg: marker.svg.replace('#336699', '#eeee11') }

async function prepare(page: Page, service: Service) {
  await configureModel(page, service)
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog', { name: '导入 SVG' })
  await dialog.getByLabel('选择文件').setInputFiles([marker, privateIcon].map(({ name, svg }) => ({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })))
  await dialog.getByRole('button', { name: /确认入库/ }).click()
  await expect(page.getByText('2 枚图标')).toBeVisible()
  const panel = await openPanel(page)
  await panel.getByLabel('图标需求').fill('画两枚不同风格的图标')
  return panel
}

function result(body: string, id: string) {
  const messages = JSON.parse(body).messages
  return messages.find((message: { tool_call_id?: string }) => message.tool_call_id === id)?.content
}

test('不能看图时按授权查名称和库内 SVG，服务只收到指定结果，不能跨任务沿用标识', async ({ page, service }) => {
  const panel = await prepare(page, service)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await expect(panel.getByLabel('模型能力')).toContainText('工具与文本')
  await panel.getByLabel('模型能力').selectOption({ label: '工具与文本' })
  const followup = delayedReply()
  service.replies.push(
    calls(tool('find', 'search_icons', { query: 'brand', limit: 1 })),
    followup.reply, deliver(final),
  )
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  const first = JSON.parse(service.requests[0].body)
  expect(first.messages[0].content).toContain('读取参考图的 SVG 源码，不能查看图片')
  const advertised = first.tools.map((item: { function: { name: string } }) => item.function.name)
  expect(advertised).toEqual(expect.arrayContaining(['search_icons', 'get_icon']))
  expect(advertised).not.toContain('render_svg')
  expect(advertised).not.toContain('browse_icons')
  expect(service.requests[0].body).not.toMatch(/brandMark|#336699/)
  const search = service.requests[1].body
  const { icons } = JSON.parse(result(search, 'find'))
  expect(icons).toEqual([{ name: 'brandMark', id: expect.any(String) }])
  expect(search).not.toContain('#336699')
  const { id } = icons[0]
  const read = tool('source', 'get_icon', { id, format: 'svg' })
  followup.finish(calls(
    read,
    tool('image', 'get_icon', { id, format: 'preview' }),
    tool('unexpected-size', 'get_icon', { id, format: 'svg', size: 24 }),
  ))
  await expect(panel.getByRole('img', { name: '当前候选 proposal' })).toBeVisible()
  await page.getByRole('button', { name: '查看 brandMark' }).click()
  await panel.getByRole('button', { name: '收起候选' }).click()
  const src = await page.getByRole('img', { name: 'brandMark', exact: true }).getAttribute('src')
  await page.getByRole('button', { name: '查看候选' }).click()
  const content = result(service.requests[2].body, 'source')
  expect(JSON.parse(content).svg).toBe(decodeURIComponent(src!.split(',')[1]))
  const rejected = result(service.requests[2].body, 'unexpected-size')
  expect(rejected).not.toMatch(/brandMark|#336699|<svg/)
  expect(rejected).toMatch(/参数|格式|尺寸/)

  service.replies.push(calls(read), deliver(final))
  await panel.getByRole('button', { name: '再生成一批' }).click()
  await expect(panel.getByRole('button', { name: '预览候选 proposal' })).toHaveCount(2)
  expect(service.requests).toHaveLength(5)
  expect(result(service.requests[4].body, 'source')).toContain('标识')
  for (const [index, request] of service.requests.entries()) {
    expect(request.body).not.toMatch(/#945628|untouched|data:image/)
    expect(request.body).not.toContain(key)
    if (index > 2) expect(request.body).not.toMatch(/brandMark|#336699/)
  }
  await expect(page.getByText('2 枚图标')).toBeVisible()
})

test('另一页撤权即停止仍在等待的请求，旧回复失效，再生成一批不重发参考图', async ({ page, service }) => {
  const panel = await prepare(page, service)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  const other = await page.context().newPage()
  await other.goto(page.url())
  await configureModel(other, service)
  const access = await openPanel(other)
  const late = delayedReply()
  service.replies.push(calls(
    tool('find', 'search_icons', { query: 'brand' }),
    tool('ready', 'deliver_candidates', { candidates: [final] }),
  ), late.reply)
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  const { id } = JSON.parse(result(service.requests[1].body, 'find')).icons[0]
  await access.getByRole('button', { name: '撤回查库授权' }).click()
  await expect.poll(() => service.cancelled).toBe(1)
  const read = tool('source', 'get_icon', { id, format: 'svg' })
  late.finish(calls(read, tool('late', 'deliver_candidates', { candidates: [privateIcon] })))
  await expect(panel.getByRole('alert')).toContainText(/撤回.*已停止.*结果未知.*无法收回/)
  await expect(panel).toContainText('仅本次任务')
  await expect(panel.getByRole('button', { name: '预览候选 proposal' })).toBeVisible()
  service.replies.push(calls(read, tool('find', 'search_icons', {})), deliver(final))
  await panel.getByRole('button', { name: '再生成一批' }).click()
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(2)
  expect(service.requests).toHaveLength(4)
  expect(service.requests[2].body).not.toMatch(/get_icon|search_icons|browse_icons/)
  for (const request of service.requests.slice(2)) expect(request.body).not.toMatch(/brandMark|untouched|#336699|#945628/)
})

test('分页查看缩略图后同时查看参考图、读取源码并试画，发送记录对应实际图像与接收方', async ({ page, service }) => {
  const panel = await prepare(page, service)
  const followup = delayedReply()
  service.replies.push(
    calls(tool('browse', 'browse_icons', { limit: 1, offset: 1 })),
    followup.reply,
    deliver(final),
  )
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  expect(service.requests[0].body).toContain('browse_icons')
  expect(service.requests[0].body).not.toMatch(/brandMark|untouched|data:image/)
  const browse = JSON.parse(result(service.requests[1].body, 'browse'))
  expect(browse.icons).toEqual([{ name: 'untouched', id: expect.any(String) }])
  expect(browse.nextOffset).toBeNull()
  expect(service.requests[1].body).not.toMatch(/#945628|#336699|brandMark/)
  const id = browse.icons[0].id
  followup.finish(calls(
    tool('ref', 'get_icon', { id, format: 'both', size: 72 }),
    tool('draft', 'render_svg', { svg: final.svg, size: 24 }),
  ))
  await expect(panel.getByRole('img', { name: '当前候选 proposal' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(1)
  expect(service.requests).toHaveLength(3)
  const sent = service.requests[2].body
  expect(JSON.parse(result(sent, 'ref')).svg).toContain('#945628')
  expect(sent).not.toMatch(/#336699|brandMark/)
  expect(sent).not.toContain(key)
  const urls: string[] = JSON.parse(sent).messages.flatMap((message: { content: unknown }) =>
    Array.isArray(message.content) ? message.content.filter(part => part.type === 'image_url').map(part => part.image_url.url) : [])
  const actual = await page.evaluate(async urls => Promise.all(urls.map(async url => {
    const image = new Image()
    image.src = url
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(image, 0, 0)
    return [image.width, image.height, ...ctx.getImageData(image.width / 2, image.height / 2, 1, 1).data]
  })), urls)
  expect(actual).toEqual([
    [48, 48, 148, 86, 40, 255],
    [72, 72, 148, 86, 40, 255],
    [24, 24, 238, 238, 17, 255],
  ])
  await panel.getByRole('button', { name: '发送记录' }).click()
  const log = page.getByRole('region', { name: '本页发送记录' })
  await expect(log.getByRole('listitem')).toHaveCount(3)
  for (const text of [service.address + '/chat/completions', 'fixture-model', '需求', '缩略图', '参考图预览', 'untouched', 'SVG 源码', '试画预览']) {
    await expect(log).toContainText(text)
  }
  for (const text of [key, '<svg', '#945628', 'brandMark', 'data:image']) await expect(log).not.toContainText(text)
})

test('查过的图标被删除时中止任务，不再用原标识读取、发送或接受迟到交稿', async ({ page, service }) => {
  const panel = await prepare(page, service)
  const late = delayedReply()
  service.replies.push(calls(tool('find', 'search_icons', { query: 'brand' })), late.reply, deliver(final))
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  const { id } = JSON.parse(result(service.requests[1].body, 'find')).icons[0]
  await page.getByRole('button', { name: '查看 brandMark' }).click()
  await page.getByRole('button', { name: '删除图标' }).click()
  late.finish(calls(tool('stale', 'get_icon', { id, format: 'both' })))
  await expect(panel.getByRole('alert')).toContainText(/参考图.*变化.*停止/)
  await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(0)
  expect(service.requests).toHaveLength(2)
  expect(service.requests[1].body).not.toContain('#336699')
})

test('模型只取参考图预览时不夹带源码，参考图标明名称，替换仍指向原图标', async ({ page, service }) => {
  const panel = await prepare(page, service)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await page.getByRole('button', { name: '查看 brandMark' }).click()
  await page.getByRole('button', { name: 'AI 修改' }).click()
  await panel.getByLabel('图标需求').fill('参考其他图标，改成亮色')
  const next = delayedReply()
  service.replies.push(calls(tool('find', 'search_icons', { query: 'untouched' })), next.reply, deliver(final))
  await panel.getByRole('button', { name: '生成修改稿' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  const { id } = JSON.parse(result(service.requests[1].body, 'find')).icons[0]
  next.finish(calls(tool('look', 'get_icon', { id, format: 'preview', size: 32 })))
  await expect(panel.getByRole('img', { name: '当前候选 proposal' })).toBeVisible()
  expect(service.requests).toHaveLength(3)
  expect(service.requests[2].body).toContain('data:image/png')
  for (const { body } of service.requests) {
    expect(body).toContain('#336699')
    expect(body).not.toContain('#945628')
  }
  await expect(panel).toContainText('参考图 · untouched')
  await expect(panel).toContainText('U+F001')
  await panel.getByRole('button', { name: '替换 brandMark' }).click()
  await expect(panel.getByRole('button', { name: '当前版本' })).toBeVisible()
  await panel.getByRole('button', { name: '收起候选' }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('U+F001')
  expect(decodeURIComponent(await details.getByRole('img').getAttribute('src') ?? '')).toContain('#eeee11')
  await page.getByRole('button', { name: '查看 untouched' }).click()
  expect(decodeURIComponent(await details.getByRole('img').getAttribute('src') ?? '')).toContain('#945628')
})

test('禁止指定项目、超量分页和任意写入，参数顺序变化仍识别重复的无进展请求', async ({ page, service }) => {
  const panel = await prepare(page, service)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  service.replies.push(
    calls(
      tool('other', 'search_icons', { project: 'other-project' }),
      tool('many', 'browse_icons', { limit: 1000 }),
      tool('write', 'delete_icon', { id: 'other-id' }),
      tool('wrong', 'render_svg', { id: 'other-id', size: 32, svg: final.svg }),
    ),
    calls(tool('a', 'search_icons', { query: 'brand', limit: 1 })),
    calls(tool('b', 'search_icons', { limit: 1, query: 'brand' })),
    deliver(final),
  )
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect(panel.getByRole('alert')).toContainText('重复')
  expect(service.requests).toHaveLength(3)
  expect(service.requests[1].body).not.toMatch(/data:image|brandMark|untouched|#336699|#945628/)
  expect(JSON.parse(result(service.requests[2].body, 'a')).icons).toEqual([{ name: 'brandMark', id: expect.any(String) }])
  await expect(page.getByText('2 枚图标')).toBeVisible()
})

test('本机检查期间撤回后不发送已准备的查库结果，保留先交付的候选', async ({ page, service }) => {
  const panel = await prepare(page, service)
  const batch = Array.from({ length: 64 }, (_, i) => ({ ...final, name: 'part-' + i }))
  service.replies.push(calls(
    tool('browse', 'browse_icons', { limit: 1 }),
    tool('ready', 'deliver_candidates', { candidates: [final] }),
    tool('batch', 'deliver_candidates', { candidates: batch }),
    tool('queue', 'search_icons', {}),
  ))
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await panel.getByRole('button', { name: '生成候选' }).click()
  const delivered = panel.getByRole('button', { name: '预览候选 proposal' })
  await expect(delivered).toBeVisible()
  await panel.getByRole('button', { name: '撤回查库授权' }).click()
  await expect(panel.getByRole('alert')).toContainText(/撤回.*后续请求未发送.*无法收回/)
  await expect(delivered).toBeVisible()
  await panel.getByRole('button', { name: '发送记录' }).click()
  const log = page.getByRole('region', { name: '本页发送记录' })
  await expect(log.getByRole('listitem')).toHaveCount(1)
  await expect(log).not.toContainText(/缩略图|查找名称|brandMark|untouched/)
  expect(service.requests).toHaveLength(1)
  expect(service.requests[0].body).not.toMatch(/data:image|brandMark|untouched|#336699|#945628/)
})

test('删除整个项目时撤销该项目在各个模型连接上的授权', async ({ page, service }) => {
  const first = await prepare(page, service)
  await first.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const other = await page.context().newPage()
  await other.goto(page.url())
  await configureModel(other, { ...service, address: service.address + '/second' })
  const second = await openPanel(other)
  await second.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  const list = await page.context().newPage()
  await list.goto('/')
  await list.getByRole('button', { name: '删除项目' }).click()
  await list.getByRole('button', { name: '确认删除' }).click()
  await expect(list.getByText('还没有项目')).toBeVisible()
  for (const panel of [first, second]) {
    await expect(panel).toContainText('仅本次任务')
    await expect(panel.getByRole('button', { name: '撤回查库授权' })).toHaveCount(0)
  }
  expect(service.requests).toHaveLength(0)
})

test('本页密钥出现在待查图形中时，服务收不到该图形的缩略图、预览或源码', async ({ page, service }) => {
  await configureModel(page, service)
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog', { name: '导入 SVG' })
  const svg = marker.svg.replace('</svg>', '<text y="15">' + key + '</text></svg>')
  await dialog.getByLabel('选择文件').setInputFiles({
    name: 'restricted.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const panel = await openPanel(page)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await panel.getByLabel('图标需求').fill('画一枚圆形图标')
  const next = delayedReply()
  service.replies.push(calls(tool('find', 'search_icons', {}), tool('browse', 'browse_icons', {})), next.reply, deliver(final))
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  const { id } = JSON.parse(result(service.requests[1].body, 'find')).icons[0]
  next.finish(calls(tool('get', 'get_icon', { id, format: 'both' })))
  await expect(panel.getByRole('img', { name: '当前候选 proposal' })).toBeVisible()
  for (const request of service.requests) {
    expect(request.body).not.toContain(key)
    expect(request.body.includes('data:image')).toBe(false)
    expect(request.body).not.toContain('#336699')
  }
})

test('本地能按独有标签找到图标，授权查库只按名称匹配且不附带整理信息', async ({ page, service }, info) => {
  await importSvgFiles(page, ['home', 'mail'])
  await configureModel(page, service)
  const panel = await openPanel(page)
  await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
  await panel.getByLabel('图标需求').fill('画一个圆形')
  await panel.getByRole('button', { name: '收起候选' }).click()
  await organizeHome(page)
  await page.getByRole('searchbox', { name: '搜索图标' }).fill(local.tag)
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(['home'])
  await page.getByRole('button', { name: '查看候选' }).click()
  await expect(panel.getByLabel('图标需求')).toHaveValue('画一个圆形')
  expect(service.preflights).toHaveLength(0)
  expect(service.requests).toHaveLength(0)
  const guess = tool('local', 'search_icons', { query: local.tag })
  const next = delayedReply()
  service.replies.push(calls(
    guess,
    tool('public', 'search_icons', { query: 'home' }),
    tool('browse', 'browse_icons', { limit: 1 }),
  ), next.reply, deliver(final))
  await panel.getByRole('button', { name: '生成候选' }).click()
  await expect.poll(() => service.requests.length).toBe(2)
  expect(service.requests[0].body).not.toContain(local.tag)
  const response = service.requests[1].body
  expect(JSON.parse(result(response, 'local'))).toEqual({ icons: [], nextOffset: null })
  const match = JSON.parse(result(response, 'public'))
  const icons = [{ name: 'home', id: expect.any(String) }]
  expect(match).toEqual({ icons, nextOffset: null })
  expect(JSON.parse(result(response, 'browse'))).toEqual({ icons, nextOffset: 1 })
  const id = match.icons[0].id
  next.finish(calls(tool('read', 'get_icon', { id, format: 'svg' })))
  await expect(panel.getByRole('img', { name: '当前候选 proposal' })).toBeVisible()
  expect(service.requests).toHaveLength(3)
  expect(JSON.parse(result(service.requests[2].body, 'read'))).toEqual({ id, name: 'home', svg: home.svg })
  for (const { url, body } of service.requests) {
    expect(url).toBe('/v1/chat/completions')
    expect(body).not.toContain(key)
    // 后续请求会回传模型自己给出的查询。仅排除这一次原参数，检查工具回复及其余全部内容。
    const outbound = body.replace(JSON.stringify(guess.function.arguments), '')
    for (const text of Object.values(local)) expect(outbound).not.toContain(text)
    expect(outbound).not.toMatch(/markSetIds|activeMarkSetId|markSets/)
  }
  const requests = service.requests.map(({ url, body }) => ({ url, body: JSON.parse(body) }))
  await writeFile(info.outputPath('requests.json'), JSON.stringify(requests, null, 2))
})
