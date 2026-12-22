import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { hash } from 'node:crypto'
import { cpus, release, tmpdir, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect, test, type Locator, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { checkDelivery, openExport } from './fixtures/delivery'
import { house, iconFiles, outlineStar } from './fixtures/thousand'

type Icon = { id: string; name: string; svg: string; markSetIds: string[]; tags: string[]; note: string; codepoint: number }
type Backup = {
  project: { name: string; sourceId: string; order: number[]; codepoints: Record<number, string>; exportSettings: object }
  icons: Icon[]
}

const path = (...parts: string[]) => test.info().outputPath(...parts)
const settings = { scope: 'all', prefix: '', suffix: '', codepointSuffix: false, perIconClass: true }
const current = (data: Backup) => data.project.order.map(i => data.icons[i])

const build = process.env.ICONKILN_DELIVERY_BUILD
const handoff = process.env.ICONKILN_HANDOFF
const files = iconFiles(build || handoff ? 1000 : 12)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const project = (page: Page) => page.getByRole('link', { name: '官网', exact: true })
const saved = (page: Page) => expect(page.getByText('已保存到本机', { exact: true })).toBeVisible({ timeout: 20_000 })

async function visit(profile: string, action: (page: Page) => Promise<void>) {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'msedge', locale: 'zh-CN', acceptDownloads: true, viewport: { width: 1440, height: 980 },
  })
  try {
    const origin = build ? 'https://iconkiln.zcy946.workers.dev' : test.info().project.use.baseURL!
    const unexpected: string[] = []
    const requests: { path: string; cache?: string; status: number }[] = []
    context.on('response', response => {
      const url = new URL(response.url())
      if (url.origin === origin) requests.push({ path: url.pathname, cache: response.headers()['cache-control'], status: response.status() })
    })
    context.on('request', req => {
      const url = new URL(req.url())
      if (['blob:', 'data:', 'file:', 'edge:'].includes(url.protocol)) return
      if (url.origin !== origin || url.search || req.method() !== 'GET' || req.postData()) {
        unexpected.push([req.method(), url.protocol, url.hostname, !!url.search, req.resourceType()].join(' '))
      }
    })
    const page = context.pages()[0]
    await page.goto(origin)
    if (build) await expect(page.locator('script[type=module]')).toHaveAttribute('src', new RegExp('^/assets/' + build + '/index-'))
    const entry = await page.locator('script[type=module]').getAttribute('src')
    console.log(origin, entry, context.browser()?.version(), action.name)
    await action(page)
    await writeFile(path('session-' + action.name + '.json'), JSON.stringify({
      date: new Date().toISOString(), origin, entry, os: release(), cpu: cpus()[0].model, memory: totalmem(),
      edge: context.browser()?.version(), unexpected, requests,
    }, null, 2))
    expect(unexpected).toEqual([])
  } finally {
    await context.close()
  }
}

async function download(page: Page, control: Locator, target: string) {
  const pending = page.waitForEvent('download', { timeout: 120_000 })
  await control.click()
  await (await pending).saveAs(target)
}

async function backup(page: Page, folder: string) {
  const row = page.getByRole('row').filter({ has: project(page) })
  const target = path(folder, 'project.json')
  await download(page, row.getByRole('button', { name: '下载项目备份' }), target)
  return JSON.parse(await readFile(target, 'utf8')) as Backup
}

async function list(page: Page) {
  await saved(page)
  await page.getByRole('link', { name: '项目列表' }).click()
}

async function replaceHome(page: Page, chimney: 1 | 2) {
  await button(page, '查看 home').click()
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill(house(chimney))
  await button(page, '确认替换').click()
  await saved(page)
}

async function add(page: Page, name: string, svg: string) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await button(page, '确认入库').click()
  await saved(page)
}

async function deliver(page: Page, folder: string) {
  await openExport(page)
  await button(page, '图标字体').click()
  const classes = page.getByLabel('为每枚图标生成 CSS 类')
  if (folder === 'first') {
    await expect(classes).not.toBeChecked()
    await classes.check()
  }
  await expect(classes).toBeChecked()
  await saved(page)
  await download(page, button(page, '导出 SVG ZIP'), path(folder, 'svg.zip'))
  await expect(button(page, '下载字体 ZIP')).toBeEnabled({ timeout: 100_000 })
  await download(page, button(page, '下载字体 ZIP'), path(folder, 'font.zip'))
  await download(page, page.getByRole('button', { name: /下载组合包/ }), path(folder, 'both.zip'))
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.screenshot({ path: path(folder, 'export.png') })
  await list(page)
  await backup(page, folder)
  await verifyFiles(page, folder)
}

type Glyph = { codepoint: number; digest: string; overlap: number; chimney: boolean[]; centre: boolean }
type Print = Record<string, Glyph[]>

// 示例页中每个字体族只提供一个实际文件。用同尺寸 SVG 作为独立的字形参照。
async function render(page: Page, dir: string, icons: Icon[]) {
  const demo = await page.context().newPage()
  try {
    await demo.goto(pathToFileURL(join(dir, 'demo.html')).href)
    return await demo.evaluate(async entries => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 100
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const prints: Record<string, Glyph[]> = {}
      for (const ext of ['ttf', 'otf', 'woff', 'woff2']) {
        const face = new FontFace('only-' + ext, 'url("./fonts/icons.' + ext + '")')
        document.fonts.add(await face.load())
        prints[ext] = []
      }
      for (const { svg, codepoint } of entries) {
        const image = new Image(100, 100)
        image.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
        await image.decode()
        ctx.clearRect(0, 0, 100, 100)
        ctx.drawImage(image, 0, 0, 100, 100)
        const reference = ctx.getImageData(0, 0, 100, 100).data
        for (const [ext, rows] of Object.entries(prints)) {
          ctx.clearRect(0, 0, 100, 100)
          ctx.font = '100px only-' + ext
          ctx.fillText(String.fromCodePoint(codepoint), 0, 85)
          const pixels = ctx.getImageData(0, 0, 100, 100).data
          let union = 0
          let common = 0
          for (let i = 0; i < pixels.length; i += 4) {
            const painted = pixels[i + 3] > 127
            const expected = reference[i + 3] > 127
            if (painted || expected) union++
            if (painted && expected && Math.abs(pixels[i] - reference[i]) <= 3 &&
                Math.abs(pixels[i + 1] - reference[i + 1]) <= 3 && Math.abs(pixels[i + 2] - reference[i + 2]) <= 3) common++
          }
          const data = await crypto.subtle.digest('SHA-256', pixels)
          const digest = [...new Uint8Array(data)].map(byte => byte.toString(16).padStart(2, '0')).join('')
          const ink = (x: number, y: number) => pixels[(100 * y + x) * 4 + 3] > 127
          rows.push({ codepoint, digest, overlap: common / union, chimney: [ink(75, 17), ink(75, 7)], centre: ink(50, 50) })
        }
      }
      return prints
    }, icons.map(({ codepoint, svg }) => ({ codepoint, svg })))
  } finally {
    await demo.close()
  }
}

async function readPrint(folder: string, kind = 'font') {
  return JSON.parse(await readFile(path(folder, kind + '-glyphs.json'), 'utf8')) as Print
}

function verifyGlyphs(print: Print, icons: Icon[], previous?: Print) {
  for (const ext of ['ttf', 'otf', 'woff', 'woff2']) {
    const glyphs = print[ext]
    expect(glyphs.map(row => row.codepoint), ext).toEqual(icons.map(icon => icon.codepoint))
    // 允许 SVG 与字体边缘的抗锯齿差异。同环境两批未换图的像素摘要仍须完全相同。
    expect(glyphs.filter(row => !(row.overlap >= 0.94)), ext).toEqual([])
    expect(new Set(glyphs.map(row => row.digest)).size, ext).toBe(icons.length)
    const [home] = icons
    expect(glyphs[0].chimney, ext).toEqual([home.svg !== house(0), home.svg === house(2)])
    const star = icons.findIndex(icon => icon.name === 'star')
    expect(glyphs[star].centre, ext).toBe(icons[star].svg !== outlineStar)
    if (previous) {
      const before = new Map(previous[ext].map(row => [row.codepoint, row.digest]))
      const changed = glyphs.filter(row => row.digest !== before.get(row.codepoint))
      expect(changed.map(row => row.codepoint), ext).toEqual([0xf001, icons[star].codepoint])
    }
  }
}

async function verifyFiles(page: Page, folder: string) {
  const icons = current(await readBackup(folder))
  const records = []
  for (const kind of ['svg', 'font', 'both'] as const) {
    const zip = path(folder, kind + '.zip')
    const checked = await checkDelivery(page, zip, icons, kind)
    // 排除 ZIP 容器时间戳。另一台电脑只需备份，重导后可将此摘要与验收记录核对。
    const files = unzipSync(await readFile(zip))
    const entries = Object.keys(files).sort().map(name => [name, hash('sha256', files[name])])
    const contentSha256 = hash('sha256', JSON.stringify(entries))
    records.push({ kind, ...checked, contentSha256 })
    if (kind === 'svg') continue
    const dir = path(folder, kind, kind === 'both' ? 'font' : '')
    const css = await readFile(join(dir, 'style.css'), 'utf8')
    const classes = Array.from(css.matchAll(/\.icon-([\w-]+)::before\s*{\s*content:\s*"\\([0-9A-F]+)"/g),
      ([, name, hex]) => [name, parseInt(hex, 16)])
    expect(classes).toEqual(icons.map(icon => [icon.name, icon.codepoint]))
    const print = await render(page, dir, icons)
    await writeFile(path(folder, kind + '-glyphs.json'), JSON.stringify(print))
    verifyGlyphs(print, icons, folder === 'second' ? await readPrint('first') : undefined)
    if (kind === 'both') expect(print).toEqual(await readPrint(folder))
  }
  const backup = hash('sha256', await readFile(path(folder, 'project.json')))
  await writeFile(path(folder, 'evidence.json'), JSON.stringify({ backup, records }, null, 2))
}

async function update(page: Page) {
  const first = await readBackup('first')
  expect(await backup(page, 'reopened')).toEqual(first)
  await project(page).click()
  expect(new URL(page.url()).hash).toBe('#project=' + first.project.sourceId)
  await replaceHome(page, 1)
  await button(page, '查看 user').click()
  await button(page, '改名').click()
  await page.getByLabel('图标名称').fill('account')
  await page.getByLabel('图标名称').press('Enter')
  await button(page, '查看 star').click()
  await button(page, '删除图标').click()
  await button(page, '确认删除').click()
  await saved(page)
  await add(page, 'star', outlineStar)
  await deliver(page, 'second')
}

async function setup(page: Page) {
  await list(page)
  await button(page, '编辑项目').click()
  await page.getByLabel('项目名称').fill('官网')
  await button(page, '保存更改').click()
  await project(page).click()
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(files)
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(
    '新增 ' + files.length + ' 枚，替换 0 枚，跳过 0 项', { timeout: 60_000 })
  await button(page, '确认入库').click()
  await button(page, '标记 home').click()
  await button(page, '标记 mail').click()
  await deliver(page, 'first')
}

const readBackup = async (folder: string) => JSON.parse(await readFile(path(folder, 'project.json'), 'utf8')) as Backup

function verifyChanges(first: Backup, second: Backup) {
  const [home, user, star, ...unmodified] = current(first)
  const next = current(second).at(-1)!
  expect(Object.values(first.project.codepoints)).not.toContain(next.id)
  expect(second.project.codepoints).toEqual({ ...first.project.codepoints, [0xf001 + files.length]: next.id })
  expect(second.project.exportSettings).toEqual(settings)
  expect(second.project.sourceId).toBe(first.project.sourceId)
  expect(current(second)).toEqual([
    { ...home, svg: house(1) }, { ...user, name: 'account' }, ...unmodified,
    { ...star, id: next.id, codepoint: 0xf001 + files.length, svg: outlineStar },
  ])
}

async function verifyHome(page: Page, chimney: 1 | 2) {
  await button(page, '查看 home').click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('U+F001')
  const preview = await details.getByRole('img').getAttribute('src')
  expect(decodeURIComponent(preview!.split(',')[1])).toBe(house(chimney))
  await saved(page)
}

async function resume(page: Page, file: string, second: Backup) {
  await list(page)
  await expect(project(page)).toHaveCount(0)
  await page.getByLabel('选择项目备份').setInputFiles(file)
  await expect(project(page)).toBeVisible({ timeout: 60_000 })
  expect(await backup(page, 'before-export')).toEqual(second)
  await project(page).click()
  const restoredId = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('project')
  expect(restoredId).toBeTruthy()
  expect(restoredId).not.toBe(second.project.sourceId)
  await button(page, '连接模型').click()
  const dialog = page.getByRole('dialog')
  for (const label of ['服务地址', '模型名', 'API Key']) await expect(dialog.getByLabel(label)).toHaveValue('')
  await expect(dialog.getByText('本页还没有发送请求。')).toBeVisible()
  await button(page, '关闭').click()
  await button(page, '生成图标').click()
  await expect(page.getByText('请先连接模型。')).toBeVisible()
  await expect(button(page, '撤回查库授权')).toHaveCount(0)
  await page.screenshot({ path: path('fresh.png') })
  await deliver(page, 'restored')

  await project(page).click()
  await replaceHome(page, 2)
  await verifyHome(page, 2)
  await button(page, '撤销').click()
  await verifyHome(page, 1)
  await button(page, '重做').click()
  await verifyHome(page, 2)
}

async function continueWork(page: Page) {
  await project(page).click()
  await verifyHome(page, 2)
  await deliver(page, 'edited')
  await project(page).click()
  await add(page, 'extra', '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="18"/></svg>')
  await list(page)
  await backup(page, 'added')
}

async function verifyHandoff(second: Backup) {
  const restored = await readBackup('restored')
  expect(restored).toEqual(second)
  const baseline = await readPrint('restored')
  if (!handoff) {
    expect(baseline).toEqual(await readPrint('second'))
    const contents = async (folder: string) => {
      const evidence = JSON.parse(await readFile(path(folder, 'evidence.json'), 'utf8'))
      return evidence.records.map((record: { contentSha256: string }) => record.contentSha256)
    }
    expect(await contents('restored')).toEqual(await contents('second'))
  }
  const editedPrint = await readPrint('edited')
  for (const ext of Object.keys(baseline)) {
    expect(editedPrint[ext].slice(1), ext).toEqual(baseline[ext].slice(1))
    expect(editedPrint[ext][0].digest, ext).not.toBe(baseline[ext][0].digest)
  }
  const edited = await readBackup('edited')
  expect(edited.project.exportSettings).toEqual(settings)
  expect(edited.project.codepoints).toEqual(second.project.codepoints)
  const [home, ...others] = current(second)
  expect(current(edited)).toEqual([{ ...home, svg: house(2) }, ...others])
  const after = await readBackup('added')
  const next = current(after).at(-1)!
  expect(next.name).toBe('extra')
  expect(next.codepoint).toBe(0xf002 + files.length)
  expect(Object.values(second.project.codepoints)).not.toContain(next.id)
  expect(after.project.codepoints).toEqual({ ...second.project.codepoints, [next.codepoint]: next.id })
  expect(current(after).slice(0, -1)).toEqual(current(edited))
  if (!handoff) expect(await readBackup('source-intact')).toEqual(second)
}

function verifyFirst(first: Backup) {
  expect(first.project.name).toBe('官网')
  expect(first.project.exportSettings).toEqual(settings)
  expect(new Set(Object.values(first.project.codepoints)).size).toBe(files.length)
  expect(current(first)).toEqual(files.map(({ name, buffer }, index) => ({
    name: name.slice(0, -4), svg: buffer.toString(),
    markSetIds: index === 0 || index === 3 ? ['default'] : [], tags: [], note: '',
    codepoint: 0xf001 + index, id: first.project.codepoints[0xf001 + index],
  })))
}

test('官网两次交付与干净 Edge 接手', async () => {
  test.setTimeout(600_000)
  const profiles = await mkdtemp(join(tmpdir(), 'iconkiln-delivery-'))
  const source = join(profiles, 'source')
  const clean = join(profiles, 'clean')
  try {
    if (!handoff) {
      await visit(source, setup)
      verifyFirst(await readBackup('first'))
      await visit(source, update)
      verifyChanges(await readBackup('first'), await readBackup('second'))
    }
    const input = handoff || path('second', 'project.json')
    const second: Backup = JSON.parse(await readFile(input, 'utf8'))
    expect(second.project.order).toHaveLength(files.length)
    expect(second.project.exportSettings).toEqual(settings)
    expect(current(second).some(icon => icon.codepoint === 0xf003)).toBe(false)
    expect(second.project.codepoints[0xf003]).toBeTruthy()
    await visit(clean, async function restore(page) { await resume(page, input, second) })
    await visit(clean, continueWork)
    if (!handoff) await visit(source, async function recheck(page) { await backup(page, 'source-intact') })
    await verifyHandoff(second)
  } finally {
    if (dirname(profiles) === tmpdir()) await rm(profiles, { recursive: true, maxRetries: 5 })
  }
})
