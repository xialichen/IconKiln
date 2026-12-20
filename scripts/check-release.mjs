// 跨两次发布实测。用一个临时 Edge 配置保留本机项目，输出脱敏的请求证据。
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'

const origin = 'https://iconkiln.zcy946.workers.dev'
const profile = await mkdtemp(join(tmpdir(), 'iconkiln-release-'))
const icon = 'private-house'
const svg = '<svg viewBox="0 0 24 24"><path fill="#f46129" d="M2 10L12 2L22 10V22H2Z"/></svg>'
const requests = []
const bad = []

async function open() {
  const context = await chromium.launchPersistentContext(profile, { channel: 'msedge', locale: 'zh-CN' })
  context.on('request', request => {
    const url = new URL(request.url())
    if (['data:', 'blob:'].includes(url.protocol)) return
    if (request.method() !== 'GET' || request.postData() || url.origin !== origin ||
      !/^\/(?:assets\/[\w./-]+|empty\.svg|kiln\.svg)?$/.test(url.pathname) || url.search ||
      JSON.stringify(request.headers()).includes(icon)) bad.push(request.resourceType())
  })
  context.on('response', response => {
    const path = new URL(response.url()).pathname
    if (!path.startsWith('/') || path.includes(icon)) return
    const headers = response.headers()
    const info = {
      path, status: response.status(), type: headers['content-type'], cache: headers['cache-control'],
      etag: headers.etag, encoding: headers['content-encoding'],
    }
    requests.push(info)
    console.log(JSON.stringify(info))
  })
  return context
}

function probe(page, path = '/', tag) {
  return page.evaluate(async ({ path, tag }) => {
    const response = await fetch(path, {
      cache: 'no-store', headers: tag ? { 'If-None-Match': tag } : {},
    })
    return { status: response.status, etag: response.headers.get('etag') }
  }, { path, tag })
}

async function visit(context) {
  const page = await context.newPage()
  const response = await page.goto(origin)
  expect(response.status()).toBe(200)
  const headers = response.headers()
  expect(headers['cache-control']).toMatch(/no-cache|max-age=0/)
  expect(headers.etag).toBeTruthy()
  const check = await probe(page, '/', headers.etag)
  expect(check.status).toBe(304)
  console.log(new Date().toISOString(), context.browser().version(), 'GET / If-None-Match → 304')
  return { page, etag: headers.etag }
}

async function preview(page) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles({
    name: icon + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await expect(dialog.getByRole('img', { name: '导入预览' })).toBeVisible({ timeout: 15000 })
  return dialog
}

let context
try {
  context = await open()
  const first = await visit(context)
  const dialog = await preview(first.page)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(first.page.getByText('U+F001')).toBeVisible()
  await expect(first.page.getByText('已保存到本机')).toBeVisible()
  const url = first.page.url()
  const image = first.page.getByRole('region', { name: '图标详情' }).getByRole('img')
  const before = await image.getAttribute('src')
  const scripts = requests.filter(r => r.path.endsWith('.js'))
  expect(scripts.length).toBeGreaterThanOrEqual(2)
  console.log('已保存一枚图标，等待更新入口。')
  await expect.poll(async () => {
    const response = await probe(first.page)
    return response.status === 200 && response.etag && response.etag !== first.etag
  }, { timeout: 900000, intervals: [10000] }).toBe(true)

  // 强制从网络重取，旧页面再次使用自己的 Worker。
  for (const script of scripts) {
    const response = await probe(first.page, script.path)
    expect(response.status).toBe(200)
    expect(response.etag).toBe(script.etag)
  }
  await (await preview(first.page)).getByRole('button', { name: '取消' }).click()
  await context.close()
  context = await open()
  const second = await visit(context)
  expect(second.etag).not.toBe(first.etag)
  await second.page.getByRole('link', { name: '未命名项目' }).click()
  await expect(second.page.getByRole('button', { name: '查看 ' + icon })).toBeVisible()
  expect(second.page.url()).toBe(url)
  await second.page.getByRole('button', { name: '查看 ' + icon }).click()
  await expect(second.page.getByText('U+F001')).toBeVisible()
  const current = second.page.getByRole('region', { name: '图标详情' }).getByRole('img')
  expect(await current.getAttribute('src')).toBe(before)
  await (await preview(second.page)).getByRole('button', { name: '取消' }).click()
  for (const response of requests.filter(r => r.path.endsWith('.js'))) {
    expect(response.type).toMatch(/javascript/)
    expect(response.cache).toMatch(/immutable/)
    expect(response.encoding).toMatch(/br|gzip|zstd/)
  }
  expect(bad).toEqual([])
  console.log('跨版本重开通过，项目地址、图形与码位一致。工作台仅发出同源静态 GET 请求。')
} finally {
  await context?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
}
