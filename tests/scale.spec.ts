import { hash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { cpus, release, totalmem } from 'node:os'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { limits, rendererMemory } from './fixtures/budgets'
import { iconFiles } from './fixtures/thousand'
import { checkDelivery, openExport } from './fixtures/delivery'

const build = process.env.ICONKILN_SCALE_BUILD
const origin = build ? 'https://iconkiln.zcy946.workers.dev' : '/'
const output = (file: string) => test.info().outputPath(file)
const files = iconFiles()
const expected = files.map(({ name, buffer }, i) => ({
  name: name.slice(0, -4), svg: buffer.toString(), codepoint: 0xf001 + i,
}))

test.use({ viewport: { width: 1440, height: 980 } })
test.beforeEach(() => {
  test.skip(test.info().config.workers > 1, '性能验收请单独使用 --workers=1')
  if (build) expect(build).toMatch(/^[0-9a-f]{7,40}$/)
})

async function checkBuild(page: Page) {
  if (build) await expect(page.locator('script[type=module]')).toHaveAttribute('src', new RegExp('^/assets/' + build + '/index-'))
}

async function importFiles(page: Page, inputs: ReturnType<typeof iconFiles>) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  await page.getByLabel('选择文件').setInputFiles(inputs)
  const summary = '新增 ' + inputs.length + ' 枚，替换 0 枚，跳过 0 项'
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(summary, { timeout: 60_000 })
}

async function adopt(page: Page, count: number) {
  await page.getByRole('dialog').getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText(count + ' 枚图标', { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('已保存到本机')).toBeVisible({ timeout: 60_000 })
}

// 大批图片解码可能推迟自动化进程读取 DOM。在页面自己的动画帧测量首个可见状态。
async function saveFeedback(page: Page) {
  return page.evaluate(() => new Promise<number>(resolve => {
    window.addEventListener('click', () => {
      const start = performance.now()
      function frame() {
        const saving = [...document.querySelectorAll('[role=status], [aria-live=polite]')].some(node =>
          /保存中|上次导入/.test(node.textContent ?? '') && node.checkVisibility())
        const elapsed = Math.ceil(performance.now() - start)
        if (saving || elapsed > 1000) resolve(elapsed)
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }, { capture: true, once: true })
  }))
}

// 用与工作台相同的可见文案记录首次反馈。等待下载事件时也计入点击前的可操作性检查。
async function measure(label: string, feedback: Locator | Promise<number>, action: () => Promise<void>) {
  const start = performance.now()
  let first: number | undefined
  const visible = 'waitFor' in feedback ? feedback.first().waitFor({ state: 'visible', timeout: 1200 })
    .then(() => Math.ceil(performance.now() - start)) : feedback
  void visible.then(ms => { first = ms }).catch(() => {})
  await action()
  const ms = Math.ceil(performance.now() - start)
  const feedbackMs = first ?? ms
  console.log(label, { ms, feedbackMs })
  expect.soft(feedbackMs, label + ' 反馈').toBeLessThanOrEqual(1000)
  return { ms, feedbackMs }
}

async function startEdit(page: Page) {
  await page.getByRole('link', { name: '未命名项目', exact: true }).click()
  await checkBuild(page)
  const select = page.getByRole('button', { name: '查看 home', exact: true })
  await select.click()
  await expect(select).toHaveAttribute('aria-pressed', 'true')
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('U+F001')
  const preview = details.getByRole('img', { name: 'home' })
  await expect(preview).toBeVisible()
  await preview.evaluate(img => (img as HTMLImageElement).decode())
  await details.getByRole('button', { name: '改名', exact: true }).click()
  const input = details.getByLabel('图标名称')
  await input.fill('house')
  await expect(input).toHaveValue('house')
}

async function download(page: Page, label: string, path: string) {
  const pending = page.waitForEvent('download', { timeout: 100_000 })
  await page.getByRole('button', { name: label }).click()
  await (await pending).saveAs(output(path))
}

test('千枚常规图标可批量入库、重开、查改、备份恢复并完整交付', async ({ page, browser }) => {
  test.setTimeout(360_000)
  const machine = {
    build, origin, edge: browser.version(), date: new Date().toISOString(), os: release(),
    cpu: cpus()[0].model, threads: cpus().length, memory: totalmem(),
    inputs: files.length, bytes: files.reduce((n, { buffer }) => n + buffer.length, 0),
    sha256: hash('sha256', JSON.stringify(expected)),
  }
  console.log(machine)
  const fontRequests: string[] = []
  page.context().on('request', request => {
    if (/\/font(?:\.worker|-runtime)/.test(request.url())) fontRequests.push(new URL(request.url()).pathname)
  })
  await page.goto(origin)
  await checkBuild(page)
  const importing = await measure('选择文件', page.getByText(/正在检查 SVG/), () => importFiles(page, files))
  const saving = await measure('确认入库', saveFeedback(page), () => adopt(page, 1000))
  const opens = []
  for (let i = 0; i < 3; i++) {
    await page.getByRole('link', { name: '项目列表' }).click()
    await expect(page.getByRole('link', { name: '未命名项目' })).toBeVisible()
    const record = await measure('打开并编辑', page.getByText(/正在读取本机项目|^图标库$/), () => startEdit(page))
    expect.soft(record.ms).toBeLessThanOrEqual(5000)
    opens.push(record)
    await page.getByLabel('图标名称').press('Escape')
  }
  await page.getByRole('button', { name: '标记 home', exact: true }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await openExport(page)
  const svg = await measure('SVG ZIP', page.getByText(/正在打包/), () => download(page, '导出 SVG ZIP', 'svg.zip'))
  await checkDelivery(page, output('svg.zip'), expected, 'svg')
  expect(fontRequests).toEqual([])
  const fontButton = page.getByRole('button', { name: '图标字体', exact: true })
  const combined = page.getByRole('button', { name: '下载组合包' })
  async function prepare(mode: string) {
    await expect(fontButton).toBeEnabled()
    const start = performance.now()
    const preparation = await measure(mode, page.getByText(/正在准备字体工具/), async () => {
      await fontButton.click()
      await expect(combined).toBeEnabled({ timeout: 95_000 })
    })
    const worker = page.workers().find(worker => worker.url().includes('font.worker'))!
    const resources = await worker.evaluate(() =>
      (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map(r => ({
        file: new URL(r.name).pathname.split('/').at(-1), start: Math.round(r.startTime),
        end: Math.round(r.responseEnd), transfer: r.transferSize, decoded: r.decodedBodySize,
      })))
    console.log(mode, resources)
    expect(resources.filter(r => r.file?.endsWith('.wasm'))).toHaveLength(2)
    return { ...preparation, resources, start }
  }
  const cold = await prepare('首次准备')
  await page.getByLabel('为每枚图标生成 CSS 类').check()
  const packing = page.getByText('正在生成字体并打包…')
  const font = await measure('字体 ZIP', packing, () => download(page, '下载字体 ZIP', 'font.zip'))
  const firstTotal = Math.ceil(performance.now() - cold.start)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await checkBuild(page)
  await openExport(page)
  const warm = await prepare('重载后准备')
  await expect(page.getByLabel('为每枚图标生成 CSS 类')).toBeChecked()
  const exports = []
  const requestsBefore = fontRequests.length
  for (let i = 1; i <= 3; i++) {
    const file = 'combined-' + i + '.zip'
    const record = await measure(file, packing, () => download(page, '下载组合包', file))
    expect.soft(record.ms).toBeLessThanOrEqual(30_000)
    exports.push(record)
  }
  expect(fontRequests).toHaveLength(requestsBefore)
  await page.getByRole('link', { name: '项目列表' }).click()
  await expect(page.getByRole('button', { name: '下载项目备份' })).toBeVisible()
  await writeFile(output('rounds.json'), JSON.stringify({
    machine, importing, saving, opens, svg, cold, font, firstTotal, warm, exports,
  }, null, 2))
  console.log('三轮完成，开始复核')
  const backup = await measure('项目备份', page.getByText('已发起下载', { exact: false }),
    () => download(page, '下载项目备份', 'backup.json'))
  const data = JSON.parse(await readFile(output('backup.json'), 'utf8'))
  expect(data.project.order.map((index: number) => data.icons[index])).toEqual(expected.map((icon, i) => ({
    ...icon, id: data.project.codepoints[icon.codepoint], markSetIds: i === 0 ? ['default'] : [], tags: [], note: '',
  })))
  const restore = await measure('恢复', page.getByText(/正在检查项目备份|正在检查图形/), async () => {
    await page.getByLabel('选择项目备份').setInputFiles(output('backup.json'))
    const copy = page.getByRole('link', { name: '未命名项目（恢复副本）' })
    await expect(copy).toBeVisible({ timeout: 60_000 })
  })
  await page.getByRole('link', { name: '未命名项目（恢复副本）' }).click()
  await expect(page.getByLabel('标记 home', { exact: true })).toHaveAttribute('aria-pressed', 'true')
  await openExport(page)
  await download(page, '导出 SVG ZIP', 'restored.zip')
  const checked = {
    standalone: await checkDelivery(page, output('font.zip'), expected, 'font'),
    restored: await checkDelivery(page, output('restored.zip'), expected, 'svg'),
    combined: [] as Awaited<ReturnType<typeof checkDelivery>>[],
  }
  for (let i = 1; i <= 3; i++) {
    checked.combined.push(await checkDelivery(page, output('combined-' + i + '.zip'), expected, 'both'))
  }
  await writeFile(output('scale.json'), JSON.stringify({
    machine, importing, saving, opens, svg, cold, font, firstTotal, warm, exports, backup, restore, checked,
  }, null, 2))
})

test('字体工具缺少缓存且首次加载中断后能重试并交付', async ({ page }) => {
  test.setTimeout(160_000)
  await page.goto(origin)
  await checkBuild(page)
  await importFiles(page, files.slice(0, 4))
  await adopt(page, 4)
  // 新的隔离配置。只阻断一次资源请求，不修改演示用站点。
  let blocked = false
  await page.context().route(/\/font\.worker-[^/]+\.js$/, route => {
    blocked = true
    return route.abort('internetdisconnected')
  }, { times: 1 })
  await openExport(page)
  const failed = await measure('首次加载中断', page.getByRole('alert'), async () => {
    await page.getByRole('button', { name: '图标字体', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('字体工具准备失败')
  })
  expect(blocked).toBe(true)
  await download(page, '导出 SVG ZIP', 'fallback.zip')
  await checkDelivery(page, output('fallback.zip'), expected.slice(0, 4), 'svg')
  const retry = await measure('重试准备', page.getByText(/正在准备字体工具/), async () => {
    await page.getByRole('button', { name: '重试准备' }).click()
    await expect(page.getByRole('button', { name: '下载字体 ZIP' })).toBeEnabled({ timeout: 95_000 })
  })
  await page.getByLabel('为每枚图标生成 CSS 类').check()
  const saved = await measure('重试下载', page.getByText(/正在生成字体并打包/),
    () => download(page, '下载字体 ZIP', 'retry.zip'))
  const result = await checkDelivery(page, output('retry.zip'), expected.slice(0, 4), 'font')
  await writeFile(output('retry.json'), JSON.stringify({ build, failed, retry, saved, result }, null, 2))
})

test('单图逐级接近处理预算，超限定位且同批独立图标仍可入库', async ({ page, browser }) => {
  test.skip(process.platform !== 'win32', '工作集采样使用 Windows 和 PowerShell 7')
  test.setTimeout(120_000)
  await page.goto(origin)
  await checkBuild(page)
  await importFiles(page, files.slice(0, 4))
  await adopt(page, 4)
  const results = []
  const kept = expected.slice(0, 4)
  const meter = await rendererMemory(browser)
  try {
    for (const { budget, samples, reason, source } of limits) {
      for (const [index, amount] of samples.entries()) {
        const skip = index === samples.length - 1
        const label = budget + '-' + amount
        const svg = source(amount)
        const normal = { ...files[0], name: 'ok-' + budget + '.svg' }
        const inputs = [{ ...files[1], name: label + '.svg', buffer: Buffer.from(svg) }, normal]
        await page.getByRole('button', { name: '导入 SVG' }).click()
        const dialog = page.getByRole('dialog')
        const summary = skip ? '新增 1 枚，替换 0 枚，跳过 1 项' : '新增 2 枚，替换 0 枚，跳过 0 项'
        meter.reset()
        const time = await measure(label, page.getByText(/正在检查 SVG/), async () => {
          await page.getByLabel('选择文件').setInputFiles(inputs)
          await expect(dialog.getByRole('status')).toHaveText(summary, { timeout: 10_000 })
        })
        results.push({ label, bytes: inputs[0].buffer.length, ...time, ...meter.read() })
        const row = dialog.getByRole('listitem').filter({ hasText: label + '.svg' })
        await expect(row).toContainText(skip ? reason : '新增 ' + label)
        if (skip) {
          kept.push({ name: 'ok-' + budget, svg: expected[0].svg, codepoint: 0xf001 + kept.length })
          await adopt(page, kept.length)
        } else {
          await dialog.getByRole('button', { name: '取消' }).click()
        }
      }
    }
  } finally {
    meter.stop()
    await writeFile(output('limits.json'), JSON.stringify({ build, results }, null, 2))
  }
  await page.reload()
  await expect(page.getByText(kept.length + ' 枚图标', { exact: true })).toBeVisible()
  await openExport(page)
  await download(page, '导出 SVG ZIP', 'kept.zip')
  await checkDelivery(page, output('kept.zip'), kept, 'svg')
})

test('两千枚图标仍能同批入库、保存并重开交付', async ({ page, browser }) => {
  test.skip(process.platform !== 'win32', '工作集采样使用 Windows 和 PowerShell 7')
  test.setTimeout(180_000)
  const inputs = iconFiles(2000)
  await page.goto(origin)
  await checkBuild(page)
  await expect(page.getByRole('button', { name: '导入 SVG' })).toBeEnabled()
  const meter = await rendererMemory(browser)
  const samples = []
  try {
    meter.reset()
    const importing = await measure('两千枚检查', page.getByText(/正在检查 SVG/), () => importFiles(page, inputs))
    samples.push({ ...importing, ...meter.read() })
    meter.reset()
    const saving = await measure('两千枚入库', saveFeedback(page), () => adopt(page, inputs.length))
    samples.push({ ...saving, ...meter.read() })
  } finally {
    meter.stop()
    await writeFile(output('large.json'), JSON.stringify({ build, samples }, null, 2))
  }
  await page.reload()
  await checkBuild(page)
  await expect(page.getByLabel('查看 battery-498', { exact: true })).toBeVisible()
  await openExport(page)
  await expect(page.getByRole('button', { name: '导出 SVG ZIP' })).toBeEnabled()
  const zip = await measure('两千枚 SVG ZIP', page.getByText(/正在打包/),
    () => download(page, '导出 SVG ZIP', 'large.zip'))
  const checked = await checkDelivery(page, output('large.zip'), inputs.map(({ buffer, name }, i) => ({
    name: name.slice(0, -4), svg: buffer.toString(), codepoint: 0xf001 + i,
  })), 'svg')
  await writeFile(output('large.json'), JSON.stringify({ build, samples, zip, checked }, null, 2))
})
