import { openExport } from './fixtures/delivery'
import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { calls, configureModel, delayedReply, deliver, key, test, tool, type Service } from './generation-service'

test('预检拒绝、读不到响应和重定向时，核对生成正文次数及本页发送记录', async ({ page, service }) => {
  const prompt = '画一艘单帆小船'
  service.replies.push('no-cors')
  const panel = page.getByRole('region', { name: '候选区' })
  const log = page.getByRole('region', { name: '本页发送记录' })
  for (const [index, path] of ['preflight', 'no-cors', 'redirect'].entries()) {
    const address = service.address + '/' + path
    await configureModel(page, { ...service, address })
    if (index === 0) await page.getByRole('button', { name: '生成图标' }).click()
    await panel.getByLabel('图标需求').fill(prompt)
    await panel.getByRole('button', { name: '生成候选' }).click()
    await expect(panel.getByRole('alert')).toContainText(/结果未知.*未自动重试/)
    await expect(panel.getByLabel('图标需求')).toHaveValue(prompt)
    expect(service.preflights).toContain('/v1/' + path + '/chat/completions')
    expect(service.requests).toHaveLength(index)
    await panel.getByRole('button', { name: '发送记录' }).click()
    const records = log.getByRole('listitem')
    await expect(records).toHaveCount(index + 1)
    const row = records.filter({ hasText: address + '/chat/completions' })
    await expect(row).toContainText('生成需求')
    await expect(row).toContainText('结果未知')
    await expect(log).not.toContainText(key)
    await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  }
  expect(service.requests.map(request => request.url)).toEqual(['/v1/no-cors/chat/completions', '/v1/redirect/chat/completions'])
  for (const request of service.requests) {
    expect(request.authenticated).toBe(true)
    expect(JSON.parse(request.body).messages.at(-1)).toEqual({ role: 'user', content: prompt })
    expect(request.body).not.toContain(key)
  }
})

const target = { name: 'ring', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="#455689"/></svg>' }
const privateIcon = { name: 'privateTile', svg: '<svg viewBox="0 0 24 24"><rect width="22" height="22" fill="#701399"/></svg>' }

async function prepare(page: Page, service: Service) {
  await configureModel(page, service)
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog', { name: '导入 SVG' })
  await dialog.getByLabel('选择文件').setInputFiles([target, privateIcon].map(({ name, svg }) =>
    ({ name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) })))
  await dialog.getByRole('button', { name: /确认入库/ }).click()
  await expect(page.getByText('2 枚图标')).toBeVisible()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '生成图标' }).click()
  return page.getByRole('region', { name: '候选区' })
}

async function backup(page: Page, filename: string) {
  const list = await page.context().newPage()
  await list.goto('/')
  const pending = list.waitForEvent('download')
  await list.getByRole('button', { name: '下载项目备份' }).click()
  const path = test.info().outputPath(filename)
  await (await pending).saveAs(path)
  await list.close()
  return readFile(path, 'utf8')
}

function samples(task: number) {
  return [16, 24, 32, 40, 48, 56, 64, 72].map((size, i) => {
    const color = [32 + task, size, 210 - i]
    const fill = '#' + Buffer.from(color).toString('hex')
    const x = i % 2 * 4
    const name = 'tile-' + task + '-' + i
    const svg = `<svg viewBox="0 0 8 8"><rect x="${x}" width="4" height="8" fill="${fill}"/></svg>`
    return { size, color, candidate: { name, svg } }
  })
}

async function checkPictures(page: Page, body: string, drafts: ReturnType<typeof samples>) {
  const urls: string[] = JSON.parse(body).messages.flatMap(({ content }: { content: unknown }) =>
    Array.isArray(content) ? content.filter(p => p.type === 'image_url').map(p => p.image_url.url) : [])
  expect(urls).toHaveLength(drafts.length)
  for (const url of urls) expect(url).toMatch(/^data:image\/png;base64,/)
  const pixels = await page.evaluate(async urls => Promise.all(urls.map(async url => {
    const image = new Image()
    image.src = url
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const pixel = (fraction: number) => Array.from(ctx.getImageData(image.width * fraction, image.height / 2, 1, 1).data)
    return [image.width, image.height, pixel(0.25), pixel(0.75)]
  })), urls)
  const clear = [0, 0, 0, 0]
  expect(pixels).toEqual(drafts.map(({ size, color }, i) => [
    size, size, i % 2 ? clear : [...color, 255], i % 2 ? [...color, 255] : clear,
  ]))
}

for (const mode of ['直接交稿', '试画 8 版再交稿']) {
  test(mode + '，新建、继续修改、修改原图标都只展示本轮交出的 3 枚', async ({ page, service }) => {
    const panel = await prepare(page, service)
    const before = await backup(page, 'before.json')
    const actions = ['新建', '继续修改', 'AI 修改']
    for (const [task, action] of actions.entries()) {
      if (task === 2) await page.getByRole('button', { name: '查看 ring' }).click()
      if (task) await page.getByRole('button', { name: action }).click()
      const prompt = action + '，画三枚半边着色的方形'
      await panel.getByLabel('图标需求').fill(prompt)
      await expect(panel).toContainText('仅本次任务')
      const variants = samples(task)
      const drafts = mode === '直接交稿' ? [] : variants
      const delivered = [1, 4, 6].map(i => variants[i].candidate)
      const count = service.requests.length
      for (const { size, candidate } of drafts) {
        service.replies.push(calls(tool(candidate.name, 'render_svg', { svg: candidate.svg, size })))
      }
      service.replies.push(deliver(...delivered))
      await panel.getByRole('button', { name: task ? '生成修改稿' : '生成候选' }).click()
      const round = panel.getByRole('group', { name: prompt, exact: true })
      await expect(round.getByRole('button', { name: /预览候选/ })).toHaveCount(3)
      const requests = service.requests.slice(count)
      expect(requests.length).toBe(drafts.length + 1)
      for (const { body, authenticated } of requests) {
        expect(authenticated).toBe(true)
        expect(body).not.toContain(key)
        expect(body).not.toMatch(/privateTile|#701399|search_icons|browse_icons|get_icon/)
        if (task !== 2) expect(body).not.toContain('#455689')
      }
      const first = JSON.parse(requests[0].body).messages.at(-1).content
      expect(first).toContain(prompt)
      if (task === 0) expect(first).toBe(prompt)
      else expect(first).toContain(task === 1 ? 'tile-0-1' : '#455689')
      for (const [index, { body }] of requests.entries()) {
        await checkPictures(page, body, drafts.slice(0, index))
      }
      for (const { name, svg } of delivered) {
        await round.getByRole('button', { name: '预览候选 ' + name }).click()
        const preview = panel.getByRole('img', { name: '当前候选 ' + name })
        expect(decodeURIComponent((await preview.getAttribute('src'))!)).toContain(svg.match(/#[0-9a-f]{6}/)![0])
      }
      if (!task) {
        await round.getByRole('button', { name: '预览候选 tile-0-1' }).click()
        await round.getByRole('checkbox', { name: '勾选候选 tile-0-4' }).check()
      }
      await expect(page.getByText('2 枚图标')).toBeVisible()
      expect(await backup(page, 'after-' + task + '.json')).toBe(before)
    }
  })
}

for (const action of ['停止生成', '撤回查库授权']) {
  test('试画中' + action + '，只保留先交付的候选，迟到的交稿和试画均失效', async ({ page, service }) => {
    const diagnostics: string[] = []
    page.on('console', message => diagnostics.push(message.text()))
    const panel = await prepare(page, service)
    if (action === '撤回查库授权') {
      await panel.getByLabel('模型与权限').click()
      await panel.getByRole('button', { name: '允许按需查阅当前项目图标库' }).click()
    }
    const [ready, more] = samples(0)
    const late = delayedReply()
    service.replies.push(calls(
      tool('ready', 'deliver_candidates', { candidates: [ready.candidate] }),
      tool('invalid', 'render_svg', { svg: '<svg/>', size: 40 }),
      tool('unsupported', 'run_program', { code: 'console.log("test-program-ran")' }),
      tool('draw', 'render_svg', { svg: ready.candidate.svg, size: ready.size }),
    ), late.reply)
    await panel.getByLabel('图标需求').fill('试画几种配色')
    await panel.getByRole('button', { name: '生成候选' }).click()
    await expect.poll(() => service.requests.length).toBe(2)
    await checkPictures(page, service.requests[1].body, [ready])
    expect(diagnostics.join('\n')).not.toContain('test-program-ran')
    await panel.getByRole('button', { name: action }).click()
    await expect.poll(() => service.cancelled).toBe(1)
    late.finish(calls(
      tool('more', 'render_svg', { svg: more.candidate.svg, size: more.size }),
      tool('late', 'deliver_candidates', { candidates: [more.candidate] }),
    ))
    await expect(panel.getByRole('alert')).toContainText(/已停止.*结果未知/)
    await expect(panel.getByRole('button', { name: /预览候选/ })).toHaveCount(1)
    await panel.getByRole('checkbox', { name: '勾选候选 ' + ready.candidate.name }).check()
    await panel.getByRole('button', { name: '加入图标库（1）' }).click()
    await expect(page.getByText('3 枚图标')).toBeVisible()
    expect(service.requests.length).toBe(2)
  })
}

test('查库授权按连接和项目隔离，逐次核对发送记录、项目备份和 SVG 包', async ({ page, service }) => {
  const diagnostics: string[] = []
  page.on('console', message => diagnostics.push(message.text()))
  page.on('pageerror', error => diagnostics.push(error.message))
  const panel = await prepare(page, service)
  const allow = panel.getByRole('button', { name: '允许按需查阅当前项目图标库' })
  const prompt = '画一块海蓝色地砖'
  const instructions = '每枚图标留出四像素间距'
  await panel.getByRole('button', { name: /项目 AI 指令/ }).click()
  await page.getByRole('textbox', { name: '项目 AI 指令' }).fill(instructions)
  await page.getByRole('button', { name: '保存指令' }).click()
  async function request(name: string, allowed: boolean) {
    const count = service.requests.length
    service.replies.push(
      calls(tool('browse', 'browse_icons', { offset: 1, limit: 1 })),
      deliver({ name, svg: samples(0)[2].candidate.svg }),
    )
    await panel.getByLabel('图标需求').fill(prompt)
    await panel.getByRole('button', { name: '生成候选' }).click()
    await expect(panel.getByRole('img', { name: '当前候选 ' + name })).toBeVisible()
    const sent = service.requests.slice(count)
    expect(sent.length).toBe(2)
    const [initial, followup] = sent
    expect(JSON.parse(initial.body).messages[0].content).toContain(instructions)
    expect(initial.body).not.toMatch(/privateTile|#701399|data:image/)
    expect(initial.body.includes('browse_icons')).toBe(allowed)
    expect(followup.body.includes('privateTile')).toBe(allowed)
    expect(followup.body.includes('data:image/png')).toBe(allowed)
    expect(followup.body).not.toContain('#701399')
    await panel.getByRole('button', { name: '发送记录' }).click()
    const log = page.getByRole('region', { name: '本页发送记录' })
    const last = log.getByRole('listitem').first()
    await expect(last).toContainText(JSON.parse(followup.body).model)
    await expect(last).toContainText(allowed ? '名称和缩略图 · privateTile' : '工具未返回图标资料')
    await expect(log).not.toContainText(key)
    await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  }

  await request('initial', false)
  await panel.getByLabel('模型与权限').click()
  await allow.click()
  await request('adopted', true)
  await panel.getByRole('checkbox', { name: '勾选候选 adopted' }).check()
  await panel.getByRole('button', { name: '加入图标库（1）' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await panel.getByRole('button', { name: '连接模型' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('模型名').fill('second-model')
  await dialog.getByRole('button', { name: '关闭' }).click()
  await request('another', false)
  await configureModel(page, service)
  await request('back', true)
  const project = await backup(page, 'authorized.json')
  expect(JSON.parse(project).project.aiInstructions).toBe(instructions)
  await openExport(page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 SVG ZIP' }).click()
  const path = test.info().outputPath('authorized.zip')
  await (await download).saveAs(path)
  const files = unzipSync(await readFile(path))
  expect(Object.keys(files).sort()).toEqual(['adopted.svg', 'icons.json', 'privateTile.svg', 'ring.svg'])
  for (const bytes of Object.values(files)) expect(strFromU8(bytes)).not.toContain(instructions)
  for (const item of [project, ...Object.values(files).map(bytes => strFromU8(bytes))]) {
    for (const value of [key, prompt, service.address, 'fixture-model', 'second-model']) expect(item).not.toContain(value)
  }
  await panel.getByRole('button', { name: '撤回查库授权' }).click()
  await request('revoked', false)
  await allow.click()
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByLabel('选择项目备份').setInputFiles(test.info().outputPath('authorized.json'))
  await page.getByRole('link', { name: /恢复副本/ }).click()
  await configureModel(page, service)
  await page.getByRole('button', { name: '生成图标' }).click()
  await expect(page.getByText('3 枚图标')).toBeVisible()
  await request('restored', false)
  for (const { body, authenticated } of service.requests) {
    expect(authenticated).toBe(true)
    expect(body).not.toContain(key)
  }
  expect(service.requests.length).toBe(12)
  expect(JSON.stringify(await page.context().storageState({ indexedDB: true }))).not.toContain(key)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(key)
  expect(diagnostics.join('\n')).not.toContain(key)
})
