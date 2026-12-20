import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { BackupFile } from '../src/projects/backup'

const projectName = '未命名项目'
const copyName = projectName + '（恢复副本）'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function add(page: Page, names: string[]) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(names.map((name, i) => ({
    name: name + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="' + (i + 1) + '"/></svg>'),
  })))
  await button(page, '确认入库').click()
}

async function list(page: Page) {
  await expect(page.getByText('已保存到本机', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
}

async function download(page: Page, file = 'original.json', name = projectName) {
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })
  const pending = page.waitForEvent('download')
  await row.getByRole('button', { name: '下载项目备份' }).click()
  const path = test.info().outputPath(file)
  await (await pending).saveAs(path)
  const text = await readFile(path, 'utf8')
  const data: BackupFile = JSON.parse(text)
  return { data, text, path }
}

async function withBranches(page: Page) {
  await add(page, ['home', ...Array.from({ length: 23 }, (_, i) => 'icon' + i)])
  await button(page, '查看 home').click()
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill('<svg viewBox="0 0 24 24"><rect width="20" height="20"/></svg>')
  await button(page, '确认替换').click()
  await add(page, ['alternate'])
  await button(page, '撤销').click()
  await button(page, '标记 home').click()
  await list(page)
  return download(page)
}

async function reject(page: Page, contents: string | Buffer, reason: RegExp) {
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'input.json', mimeType: 'application/json', buffer: Buffer.from(contents),
  })
  await expect(page.getByRole('alert')).toContainText(reason)
  await expect(page.getByRole('table').getByRole('link')).toHaveText([projectName])
}

test('拒绝同一对象中转义写法不同的重复字段，指出 JSON 出错位置', async ({ page }) => {
  await page.goto('/')
  await list(page)
  const { text } = await download(page)
  await reject(page, text.replace('"name":', '"na\\u006de":"old","name":'), /JSON.*重复字段.*name.*位置/)
  await page.reload()
  expect((await download(page, 'unchanged.json')).text).toBe(text)
})

test('按实际内容识别文件，限制 JSON 嵌套和条目，读取异常不进入图标导入', async ({ page }) => {
  await page.goto('/')
  await list(page)
  await reject(page, Buffer.from([0xc0, 0x80]), /UTF-8/)
  await reject(page, '{"kind":"unknown"}', /无法识别.*类型/)
  await reject(page, '['.repeat(64) + ']'.repeat(64), /JSON.*嵌套/)
  await reject(page, '[' + '0,'.repeat(1_000_000) + '0]', /JSON.*条目/)
  await reject(page, '{"kind":"iconkiln.project","version":1.00000000000000001}', /整数/)
  await reject(page, '{"kind":"iconkiln.project","version":1.25}', /整数/)
  await reject(page, '{"kind":"iconkiln.project","version":0}', /版本/)
  await reject(page, '{"kind":"iconkiln.project"}', /版本/)
  await page.reload()
  await expect(page.getByRole('table').getByRole('link')).toHaveText([projectName])
})

test('两万枚图标保留五十步标记，完整备份后能再次恢复所有历史和停用码位', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await add(page, ['retired'])
  await list(page)
  const { data } = await download(page)
  const [retired] = data.icons
  const order = Array.from({ length: 20_000 }, (_, i) => i)
  data.icons = order.map(i => {
    const id = crypto.randomUUID()
    const codepoint = 0xf0000 + i
    data.project.codepoints[codepoint] = id
    return { ...retired, id, name: 'item-' + i, codepoint }
  })
  data.history = {
    current: 50,
    nodes: Array.from({ length: 51 }, (_, step) => {
      if (step) order[step - 1] = data.icons.push({ ...data.icons[step - 1], marked: true }) - 1
      return { parent: step ? step - 1 : null, redo: step === 50 ? null : step + 1, order: [...order] }
    }),
  }
  data.project.order = order
  const path = test.info().outputPath('marked.json')
  await writeFile(path, JSON.stringify(data))
  await page.getByLabel('选择项目备份').setInputFiles(path)
  await expect(page.getByRole('row', { name: /恢复副本/ })).toContainText('20000 枚图标', { timeout: 15_000 })
  const output = await download(page, 'full.json', copyName)
  expect(output.data.history.nodes.map(node => node.order.length)).toEqual(Array(51).fill(20_000))
  expect(output.data.icons.filter(icon => icon.marked)).toHaveLength(50)
  expect(output.data.project.codepoints[0xf001]).toBe(retired.id)
  await page.getByLabel('选择项目备份').setInputFiles(output.path)
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(3, { timeout: 15_000 })
})

test('区分文件过大、历史展开超限和 JSON 损坏，定位出错步骤或字符', async ({ page }) => {
  await page.goto('/')
  await add(page, ['home'])
  await list(page)
  const { data, text } = await download(page)
  const dataTransfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    const chunk = new Blob([new Uint8Array(1024 * 1024)])
    transfer.items.add(new File([...Array(128).fill(chunk), 'x'], 'large.json'))
    return transfer
  })
  await page.getByRole('main').dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
  await expect(page.getByRole('alert')).toContainText('128 MiB')
  data.history.nodes[0].order = [0]
  data.history.nodes[1].order = Array(1_000_000).fill(0)
  data.history.nodes.push({ parent: 1, redo: null, order: Array(1_000_000).fill(0) })
  await reject(page, JSON.stringify(data), /历史 #2.*展开.*200 万/)
  await reject(page, '{"kind":"x",}', /JSON.*语法.*位置 13/)
  await reject(page, text.replace('home', '\\ud800'), /JSON.*Unicode.*位置/)
  await page.reload()
  expect((await download(page, 'unchanged.json')).text).toBe(text)
})

test('当前 24 枚正常，旧历史或另一分支单独损坏时定位错误，不产生副本', async ({ page }) => {
  await page.goto('/')
  const { data, text } = await withBranches(page)
  expect(data.project.order).toHaveLength(24)
  const { nodes } = data.history
  const old = nodes[1].order[0]
  const alternate = nodes[3].order[24]
  for (const [index, reason] of [
    [old, /历史 #1.*home.*图形/],
    [alternate, /历史 #3.*alternate.*图形/],
  ] as const) {
    expect(data.project.order).not.toContain(index)
    const broken = structuredClone(data)
    broken.icons[index].svg = '<svg/>'
    const path = test.info().outputPath('broken-' + index + '.json')
    const contents = JSON.stringify(broken)
    await writeFile(path, contents)
    await page.getByLabel('选择项目备份').setInputFiles(path)
    await expect(page.getByRole('alert')).toContainText(reason)
    await expect(page.getByRole('table').getByRole('link')).toHaveText([projectName])
    expect(await readFile(path, 'utf8')).toBe(contents)
  }
  const missing = structuredClone(data)
  missing.history.nodes[1].order[0] = data.icons.length
  await reject(page, JSON.stringify(missing), /历史 #1.*引用/)
  missing.history.nodes[1].order[0] = nodes[1].order[1]
  await reject(page, JSON.stringify(missing), /历史 #1.*身份/)
  // 另一条分支本身可重做，但当前步骤必须位于父节点记住的那条路径上。
  const wrong = structuredClone(data)
  wrong.history.nodes[2].redo = 3
  await reject(page, JSON.stringify(wrong), /历史 #2.*重做.*当前位置/)
  await page.reload()
  expect((await download(page, 'unchanged.json')).text).toBe(text)
})

test('恢复写入中断后重开，原项目 30 枚不变，重试只新增一份完整副本', async ({ page, context }) => {
  await page.goto('/')
  const original = await withBranches(page)
  await page.getByRole('link', { name: projectName }).click()
  await add(page, ['a', 'b', 'c', 'd', 'e', 'f'])
  await list(page)
  const latest = await download(page, 'latest.json')
  expect(latest.data.project.order).toHaveLength(30)

  // 在真实新增请求成功后、事务提交前中止，保留浏览器自身的回滚行为。
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await page.getByLabel('选择项目备份').setInputFiles(original.path)
  await expect(page.getByRole('alert')).toContainText(/写入中断.*重试.*已有项目未变/)
  await expect(page.getByRole('table').getByRole('link')).toHaveText([projectName])
  await page.close()

  const reopened = await context.newPage()
  await reopened.goto('/')
  await expect(reopened.getByRole('table').getByRole('link')).toHaveText([projectName])
  expect((await download(reopened, 'after-abort.json')).text).toBe(latest.text)
  await reopened.getByLabel('选择项目备份').setInputFiles(original.path)
  await expect(reopened.getByRole('link', { name: copyName })).toBeVisible()
  await reopened.reload()
  await expect(reopened.getByRole('table').getByRole('link')).toHaveCount(2)
  const copy = await download(reopened, 'retry.json', copyName)
  expect(copy.data).toEqual({ ...original.data, project: { ...original.data.project, name: copyName } })
  expect((await download(reopened, 'unchanged.json')).text).toBe(latest.text)
  expect(await readFile(original.path, 'utf8')).toBe(original.text)
})

test('模拟后续格式逐版迁移，每步检查结构和内容等价，失败保留原文件', async ({ page }) => {
  await page.goto('/')
  const { data, path, text } = await withBranches(page)
  const { project, ...rest } = data
  const v2 = JSON.stringify({ ...rest, version: 2, metadata: project })
  await reject(page, v2, /新版/)

  // 单独启动使用模拟版本的工作台。仍从项目列表操作，不变更本机数据库版本。
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false, logLevel: 'error',
    resolve: { alias: { './backupVersions': resolve('tests/fixtures/backupVersions.ts') } },
    server: { host: '127.0.0.1', port: 0, watch: null },
    optimizeDeps: { include: ['css-tree', 'saxen', 'canvaskit-wasm', 'fflate'] },
  })
  try {
    await server.listen()
    await page.goto(server.resolvedUrls!.local[0])
    await list(page)
    for (const [name, reason] of [
      ['中间版本损坏', /v1.*v2.*码位/],
      ['末版改动历史', /v2.*v3.*重做/],
      ['末版改动标记', /v2.*v3.*内容不一致/],
    ] as const) {
      const file = test.info().outputPath(name + '.json')
      const contents = JSON.stringify({ ...data, project: { ...project, name } })
      await writeFile(file, contents)
      await page.getByLabel('选择项目备份').setInputFiles(file)
      await expect(page.getByRole('alert')).toContainText(reason)
      expect(await readFile(file, 'utf8')).toBe(contents)
    }
    await page.reload()
    await expect(page.getByRole('table').getByRole('link')).toHaveText([projectName])
    await page.getByLabel('选择项目备份').setInputFiles(path)
    await expect(page.getByRole('link', { name: copyName })).toBeVisible()
    await page.reload()
    const copy = await download(page, 'migrated.json', copyName)
    expect(copy.data).toEqual({ ...data, project: { ...project, name: copyName } })
    expect(await readFile(path, 'utf8')).toBe(text)
    await page.getByLabel('选择项目备份').setInputFiles({
      name: 'test-v2.json', mimeType: 'application/json', buffer: Buffer.from(v2),
    })
    await expect(page.getByRole('row', { name: /恢复副本 2/ })).toContainText('24 枚图标')
  } finally {
    await server.close()
  }
})
