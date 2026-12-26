import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const providers = {
  deepseek: { name: 'DeepSeek', model: 'deepseek-flash', options: { max_tokens: 8192 } },
  openai: { name: 'OpenAI', model: 'gpt-5.4-mini', options: { max_completion_tokens: 2048, store: false } },
}
const cases = ['default', 'library', 'custom']
const prompt = '给我一个旗帜图标'
const custom = '使用橙红色实心剪影，所有图形均用 #e54b18 填充，无描边、渐变或阴影。'
const origin = 'http://127.0.0.1:4180'
const output = 'playwright-report/live'
const shapes = [
  '<path d="M3 12 12 3l9 9M5 10v10h5v-6h4v6h5V10"/>',
  '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
  '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
  '<path d="M12 21C-6 9 6 0 12 7c6-7 18 2 0 14Z"/>',
]

// 真实密钥只由 PowerShell 读取和使用。网页和 Node 都拿不到它。
function providerRequest(provider, body) {
  return new Promise((resolve, reject) => {
    const args = ['-NoProfile', '-NonInteractive', '-File', 'scripts/model-request.ps1', '-Provider', provider.name]
    if (!body) args.push('-CheckOnly')
    const proc = execFile('pwsh', args, { windowsHide: true, timeout: 95_000 }, (error, stdout, stderr) => {
      if (error) {
        const safe = stderr.trim().match(/(?:CredReadW \d+|HTTP \d{3}|(?:credential|input|connection|response) failed \(\w+Exception\))$/)
        reject(new Error(provider.name + ' ' + (safe?.[0] ?? 'PowerShell 请求失败')))
      } else resolve(stdout)
    })
    proc.stdin.on('error', () => reject(new Error('无法写入测试请求')))
    proc.stdin.end(body)
  })
}

async function prepare(page, model, scenario) {
  const click = name => page.getByRole('button', { name }).click()
  await page.goto(origin)
  await click('导入 SVG')
  await page.getByLabel('选择文件').setInputFiles(shapes.map((shape, i) => ({
    name: 'icon' + (i || '') + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg viewBox="0 0 24 24" fill="none" stroke="#25354a" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + shape + '</svg>'),
  })))
  await click('确认入库')
  await expect(page.getByText('5 枚图标', { exact: true })).toBeVisible()
  await click('生成图标')
  await click('连接模型')
  await page.getByLabel('服务地址').fill(origin + '/v1')
  await page.getByLabel('模型名').fill(model)
  await page.getByLabel('API Key').fill(crypto.randomUUID())
  await click(/^关闭$/)
  if (scenario === 'library') {
    await page.getByLabel('模型与权限').click()
    await click('允许按需查阅当前项目图标库')
    await page.getByLabel('模型与权限').click()
  }
  if (scenario === 'custom') {
    await click(/项目 AI 指令/)
    await page.getByRole('textbox', { name: '项目 AI 指令' }).fill(custom)
    await click('保存指令')
  }
  await page.getByLabel('图标需求').fill(prompt)
  await click('生成候选')
}

// 只统计图铸实际接收、通过 SVG 检查的候选。不记录原始接口响应。
function styles(images) {
  return images.map(image => {
    const source = decodeURIComponent(image.src.slice(image.src.indexOf(',') + 1))
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml')
    const paths = [...svg.querySelectorAll('path,line,circle,rect,ellipse,polygon,polyline')]
    function values(name, fallback) {
      return [...new Set(paths.map(path => path.closest('[' + name + ']')?.getAttribute(name) ?? fallback))]
    }
    return {
      fill: values('fill', 'black'), stroke: values('stroke', 'none'),
      width: values('stroke-width', '1'), cap: values('stroke-linecap', 'butt'), join: values('stroke-linejoin', 'miter'),
    }
  })
}

// 这些检查针对上面的合成样本，图形语义和视觉比例仍需对照截图。
export function checkStyles(scenario, candidates) {
  const expected = scenario === 'custom' ? { fill: '#e54b18', stroke: 'none' }
    : { fill: 'none', cap: 'round', join: 'round', ...(scenario === 'library' ? { width: '2' } : { stroke: 'currentColor' }) }
  for (const [index, candidate] of candidates.entries()) {
    for (const [name, value] of Object.entries(expected)) {
      const actual = candidate[name]
      if (actual.length !== 1 || actual[0].toLowerCase() !== value.toLowerCase()) {
        throw new Error('候选 ' + (index + 1) + ' 的 ' + name + ' 不符合预期，请查看截图')
      }
    }
    if (scenario === 'library') {
      const [color] = candidate.stroke
      if (candidate.stroke.length !== 1 || /^(none|url\()/i.test(color)) throw new Error('候选没有使用单色描边')
      if (color.toLowerCase() !== '#25354a') console.warn('候选 ' + (index + 1) + ' 的描边色值与参考图不同')
    }
  }
}

async function run(browser, provider, scenario) {
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  let requests = 0
  let failure
  // 仅本次隔离页面能触发请求。静态文件直接从 dist 读取，不启动代理或监听端口。
  await context.route('**/*', async route => {
    const request = route.request()
    const { origin: host, pathname } = new URL(request.url())
    if (host !== origin) return route.abort()
    if (request.method() === 'GET' && /^\/(?:assets\/[\w.-]+\.(?:js|css)|kiln\.svg|empty\.svg)?$/.test(pathname)) {
      return route.fulfill({ path: pathname === '/' ? 'dist/index.html' : 'dist' + pathname })
    }
    if (request.method() !== 'POST' || pathname !== '/v1/chat/completions' || failure) return route.abort()
    try {
      const body = request.postDataJSON()
      const [system, user] = body.messages
      if (body.model !== provider.model || user.content !== prompt || system.role !== 'system' ||
        !system.content.includes(scenario === 'custom' ? custom : '单色圆角线条') ||
        body.tools.some(tool => tool.function.name === 'browse_icons') !== (scenario === 'library')) {
        throw new Error('实际请求不符合测试场景，已停止')
      }
      if (++requests > 6) throw new Error('本场景已达 6 次请求上限')
      const json = await providerRequest(provider, JSON.stringify({ ...body, ...provider.options }))
      const { choices, usage } = JSON.parse(json)
      const tools = choices[0].message.tool_calls?.map(call => call.function.name) ?? []
      const summary = { tools, finish: choices[0].finish_reason, input: usage?.prompt_tokens, output: usage?.completion_tokens }
      console.log(provider.name, scenario, requests, JSON.stringify(summary))
      await route.fulfill({ status: 200, json: { choices } })
    } catch (error) {
      failure = error
      await route.abort()
    }
  })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    await prepare(page, provider.model, scenario)
    const panel = page.getByRole('region', { name: '候选区' })
    await expect(panel.getByRole('button', { name: '停止生成' })).toBeHidden({ timeout: 130_000 })
    const candidates = await panel.getByRole('button', { name: /预览候选/ }).locator('img').evaluateAll(styles)
    const referenced = await panel.getByText(/^参考图 · /).isVisible()
    const file = output + '/' + provider.name + '-' + scenario + '.png'
    await page.screenshot({ path: file })
    console.log(JSON.stringify({ model: provider.model, scenario, referenced, candidates, file }))
    if (failure) throw failure
    if (!candidates.length || await panel.getByRole('alert').isVisible()) throw new Error('候选交付异常，请查看截图')
    if (scenario === 'library' && !referenced) throw new Error('首枚候选未使用参考图')
    checkStyles(scenario, candidates)
  } finally {
    await context.close()
  }
}

async function main([service, scenario = 'library']) {
  if (service === 'check') {
    for (const provider of Object.values(providers)) {
      try { console.log((await providerRequest(provider)).trim()) }
      catch (error) { console.error(error.message); process.exitCode = 1 }
    }
    return
  }
  if (!Object.hasOwn(providers, service) || ![...cases, 'all'].includes(scenario)) {
    console.error('npm run test:live -- check | <deepseek|openai> [default|library|custom|all]')
    process.exitCode = 1
    return
  }
  await mkdir(output, { recursive: true })
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    for (const name of scenario === 'all' ? cases : [scenario]) {
      await run(browser, providers[service], name)
    }
  } finally {
    await browser.close()
  }
}

if (import.meta.main) await main(process.argv.slice(2))
