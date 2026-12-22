import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { hash } from 'node:crypto'
import { cpus, release, tmpdir, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { checkDelivery, openExport } from './fixtures/delivery'
import { house, iconFiles, outlineStar, workbenchFiles } from './fixtures/thousand'
import { addTag, setNote } from './fixtures/iconMetadata'
import { editHome, measure, saveFeedback } from './fixtures/timing'
import type { BackupFile as Backup } from '../src/projects/backup'

type Icon = Backup['icons'][number]

const path = (...parts: string[]) => test.info().outputPath(...parts)
const current = (data: Backup) => data.project.order.map(i => data.icons[i])

const build = process.env.ICONKILN_DELIVERY_BUILD
const handoff = process.env.ICONKILN_HANDOFF
// 首版验收使用常规样本 v1。独立接手按第二份备份选择样本，和访问本机或正式构建无关。
const supplied: Backup | undefined = handoff ? JSON.parse(readFileSync(handoff, 'utf8')) : undefined
const legacyBuild = build === '10d7373'
const workbench = supplied ? supplied.version === 2 : !legacyBuild
const settings = { scope: 'all', prefix: workbench ? 'ui-' : '', suffix: '', codepointSuffix: false, perIconClass: true }
const full = !handoff && process.env.ICONKILN_WORKBENCH_SCALE === '1'
const timed = () => !handoff && !build && test.info().config.workers === 1
const count = full || supplied?.project.order.length === 1000 ? 1000 : 12
const files = workbench ? workbenchFiles(count) : iconFiles()
const newLeft = '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><path d="M5 50L45 10V35H95V65H45V90Z"></path></svg>'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const project = (page: Page) => page.getByRole('link', { name: '官网', exact: true })
const saved = (page: Page) => expect(page.getByText('已保存到本机', { exact: true })).toBeVisible({ timeout: 20_000 })
const measurements: Record<string, Awaited<ReturnType<typeof measure>>> = {}

async function record(label: string, feedback: Locator | (() => Promise<number>), run: () => Promise<void>, limit?: number) {
  if (!timed()) return run()
  const result = await measure(label, typeof feedback === 'function' ? feedback() : feedback, run)
  measurements[label] = result
  if (limit) expect.soft(result.ms, label).toBeLessThanOrEqual(limit)
}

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
  await record(folder + ' 备份', row.getByText(/正在准备备份|已发起下载/),
    () => download(page, row.getByRole('button', { name: '下载项目备份' }), target))
  return JSON.parse(await readFile(target, 'utf8')) as Backup
}

async function list(page: Page) {
  await saved(page)
  await page.getByRole('link', { name: '项目列表' }).click()
}

async function replaceHome(page: Page, chimney: 1 | 2) {
  const home = button(page, '查看 home')
  const source = page.getByRole('textbox', { name: 'SVG 源码' })
  if (!legacyBuild) {
    await home.dblclick()
    await expect(source).toHaveValue(house(chimney === 1 ? 0 : 1))
  } else {
    await home.click()
    await button(page, '替换图形').click()
  }
  await source.fill(house(chimney))
  await expect(button(page, '确认替换')).toBeEnabled()
  await record('替换 home ' + chimney, page.getByText('保存中…'), async () => {
    await button(page, '确认替换').click()
    await saved(page)
  })
}

async function add(page: Page, name: string, svg: string) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await record('新增 ' + name, () => saveFeedback(page), async () => {
    await button(page, '确认入库').click()
    await saved(page)
  })
}

async function deliver(page: Page, folder: string) {
  await openExport(page)
  await expect(page.getByLabel('文件名前缀')).toHaveValue(settings.prefix)
  await record(folder + ' 准备字体', page.getByText(/正在准备字体工具/), async () => {
    await button(page, '图标字体').click()
    await expect(button(page, '下载字体 ZIP')).toBeEnabled({ timeout: 100_000 })
  })
  const classes = page.getByLabel('为每枚图标生成 CSS 类')
  if (folder === 'first') {
    await expect(classes).not.toBeChecked()
    await classes.check()
  }
  await expect(classes).toBeChecked()
  await saved(page)
  await record(folder + ' SVG', page.getByText(/正在打包/),
    () => download(page, button(page, '导出 SVG ZIP'), path(folder, 'svg.zip')))
  const packing = page.getByText('正在生成字体并打包…')
  await record(folder + ' 字体', packing,
    () => download(page, button(page, '下载字体 ZIP'), path(folder, 'font.zip')))
  for (const file of folder === 'first' && timed() ? ['both', 'both-2', 'both-3'] : ['both']) {
    const combined = page.getByRole('button', { name: /下载组合包/ })
    await expect(combined).toBeEnabled()
    await record(folder + ' ' + file, packing, () => download(page, combined, path(folder, file + '.zip')), 30_000)
  }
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
      expect(changed.map(row => row.codepoint), ext).toEqual(
        workbench ? [0xf001, 0xf005, icons[star].codepoint] : [0xf001, icons[star].codepoint])
    }
  }
}

async function verifyFiles(page: Page, folder: string) {
  const icons = current(await readBackup(folder))
  const records = []
  const packs = ['svg', 'font', 'both']
  if (folder === 'first' && timed()) packs.push('both-2', 'both-3')
  for (const pack of packs) {
    const kind = pack === 'svg' || pack === 'font' ? pack : 'both'
    const zip = path(folder, pack + '.zip')
    const checked = await checkDelivery(page, zip, icons, kind, settings.prefix)
    // 排除 ZIP 容器时间戳。另一台电脑只需备份，重导后可将此摘要与验收记录核对。
    const files = unzipSync(await readFile(zip))
    for (const [name, bytes] of Object.entries(files)) {
      expect(name + '\n' + Buffer.from(bytes).toString(), kind + '/' + name)
        .not.toMatch(/首页内测|交接前核对烟囱|网站内测|后台内测|markSetIds|activeMarkSetId/)
    }
    const entries = Object.keys(files).sort().map(name => [name, hash('sha256', files[name])])
    const contentSha256 = hash('sha256', JSON.stringify(entries))
    records.push({ kind: pack, ...checked, contentSha256 })
    if (kind === 'svg') continue
    const dir = path(folder, pack, kind === 'both' ? 'font' : '')
    const css = await readFile(join(dir, 'style.css'), 'utf8')
    const classes = Array.from(css.matchAll(/\.icon-([\w-]+)::before\s*{\s*content:\s*"\\([0-9A-F]+)"/g),
      ([, name, hex]) => [name, parseInt(hex, 16)])
    expect(classes).toEqual(icons.map(icon => [icon.name, icon.codepoint]))
    const print = await render(page, dir, icons)
    await writeFile(path(folder, pack + '-glyphs.json'), JSON.stringify(print))
    verifyGlyphs(print, icons, folder === 'second' ? await readPrint('first') : undefined)
    if (kind === 'both') expect(print).toEqual(await readPrint(folder))
  }
  const backup = hash('sha256', await readFile(path(folder, 'project.json')))
  await writeFile(path(folder, 'evidence.json'), JSON.stringify({ backup, records }, null, 2))
}

async function maintainArrows(page: Page) {
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  const grid = page.getByRole('button', { name: /^查看 / })
  const arrows = ['down', 'left', 'right', 'up']
  await search.fill('arrow')
  await button(page, '选中搜索结果').click()
  await button(page, '批量操作').click()
  await expect(page.getByRole('radio', { name: '选中项' })).toBeChecked()
  await button(page, '按名称排序').click()
  await expect(grid).toHaveText(arrows.map(name => 'arrow-' + name))
  await page.getByLabel('查找').fill('arrow-')
  await button(page, '批量改名 4 枚').click()
  await expect(toolbar).toContainText('匹配 0 · 已选 4')
  await button(page, '批量操作').click()
  await search.fill('down | right | up')
  await expect(toolbar).toContainText('匹配 3 · 已选 4')
  await button(page, '删除图标').click()
  const dialog = page.getByRole('dialog', { name: '删除 4 枚图标？' })
  await expect(dialog).toContainText('其中 1 枚不在当前搜索结果中')
  await dialog.getByText('查看删除明细').click()
  await expect(dialog.getByRole('listitem').filter({ hasText: '搜索结果外' })).toContainText('left')
  await page.screenshot({ path: path('filtered-delete.png') })
  await button(page, '确认删除').click()
  await search.fill(arrows.join(' | '))
  await expect(grid).toHaveCount(0)
  await button(page, '撤销').click()
  await expect(grid).toHaveText(arrows)
  await expect(button(page, '标记 left')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '选中搜索结果').click()

  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles([
    { name: 'left.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(newLeft) },
    { name: 'star.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(outlineStar) },
  ])
  await page.getByLabel('按名称匹配替换').check()
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('新增 1 枚，替换 1 枚，跳过 0 项')
  await record('混合入库', () => saveFeedback(page), async () => {
    await button(page, '确认入库').click()
    await saved(page)
  })
  await expect(search).toHaveValue('')
  await search.fill('首页内测 | mail')
  await expect(grid).toHaveText(['home', 'mail'])
  await expect(toolbar).toContainText('匹配 2 · 已选 4')
  const panel = await openExport(page)
  const all = panel.getByRole('radio', { name: '全部 ' + files.length })
  await expect(all).toBeChecked()
  await record('快速下载', page.getByRole('button', { name: /正在打包/ }),
    () => download(page, button(page, '快速下载 SVG ZIP'), path('arrows.zip')))
  const selected = unzipSync(await readFile(path('arrows.zip')))
  expect(Object.keys(selected).sort()).toEqual(arrows.map(name => name + '.svg'))
  for (const name of arrows) {
    const original = files.find(file => file.name === 'arrow-' + name + '.svg')!
    expect(strFromU8(selected[name + '.svg'])).toBe(name === 'left' ? newLeft : original.buffer.toString())
  }
  await expect(all).toBeChecked()
  await expect(toolbar).toContainText('匹配 2 · 已选 4')
}

async function update(page: Page) {
  const first = await readBackup('first')
  expect(await backup(page, 'reopened')).toEqual(first)
  await project(page).click()
  expect(new URL(page.url()).hash).toBe('#project=' + first.project.sourceId)
  await replaceHome(page, 1)
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  if (workbench) await search.fill('user')
  await button(page, '查看 user').click()
  await button(page, '改名').click()
  await page.getByLabel('图标名称').fill('account')
  await page.getByLabel('图标名称').press('Enter')
  if (workbench) {
    await button(page, '查看图标').click()
    await expect(button(page, '查看 account')).toBeFocused()
    await button(page, '返回 user 的搜索结果').click()
    await expect(search).toHaveValue('user')
    await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('匹配 0 · 已选 1')
    await search.fill('star')
  }
  await button(page, '查看 star').click()
  await button(page, '删除图标').click()
  if (legacyBuild) await button(page, '确认删除').click()
  await saved(page)
  if (workbench) await maintainArrows(page)
  else await add(page, 'star', outlineStar)
  await deliver(page, 'second')
}

async function setup(page: Page) {
  await list(page)
  await button(page, '编辑项目').click()
  await page.getByLabel('项目名称').fill('官网')
  await button(page, '保存更改').click()
  await project(page).click()
  await button(page, '导入 SVG').click()
  await record('检查文件', page.getByText(/正在检查 SVG/), async () => {
    await page.getByLabel('选择文件').setInputFiles(files)
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText(
      '新增 ' + files.length + ' 枚，替换 0 枚，跳过 0 项', { timeout: 60_000 })
  })
  await record('确认入库', () => saveFeedback(page), async () => {
    await button(page, '确认入库').click()
    await expect(page.getByText(files.length + ' 枚图标', { exact: true })).toBeVisible({ timeout: 60_000 })
    await saved(page)
  })
  await button(page, '标记 home').click()
  await button(page, '标记 mail').click()
  if (workbench) {
    await button(page, '查看 home').click()
    await addTag(page, '首页内测')
    await setNote(page, '交接前核对烟囱')
    await button(page, '批量操作').click()
    await button(page, '重命名标记集').click()
    await page.getByLabel('标记集名称').fill('网站内测')
    await button(page, '保存名称').click()
    await button(page, '新建标记集').click()
    await page.getByLabel('标记集名称').fill('后台内测')
    await button(page, '创建标记集').click()
    await button(page, '标记 home').click()
    await button(page, '标记 arrow-left').click()
    await openExport(page)
    await page.getByLabel('文件名前缀').fill('ui-')
    await saved(page)
  }
  if (timed()) {
    for (let i = 1; i <= 3; i++) {
      await list(page)
      await expect(project(page)).toBeVisible()
      await record('打开并编辑 ' + i, page.getByText(/正在读取本机项目|^图标库$/), async () => {
        await project(page).click()
        await editHome(page)
      }, 5000)
      await page.getByLabel('图标名称').press('Escape')
    }
  }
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
  const [mail, left, right, up, down, ...charts] = unmodified
  const ordered = workbench ? [
    mail, { ...down, name: 'down' }, { ...left, name: 'left', svg: newLeft },
    { ...right, name: 'right' }, { ...up, name: 'up' }, ...charts,
  ] : unmodified
  expect(current(second)).toEqual([
    { ...home, svg: house(1) }, { ...user, name: 'account' }, ...ordered,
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

async function verifyRestoredWorkbench(page: Page, second: Backup) {
  const grid = page.getByRole('button', { name: /^查看 / })
  await expect(grid).toHaveText(current(second).map(icon => icon.name))
  await verifyHome(page, 1)
  await expect(button(page, '移除标签 首页内测')).toBeVisible()
  await expect(page.getByRole('textbox', { name: '备注' })).toHaveValue('交接前核对烟囱')
  await button(page, '历史记录').click()
  const history = page.getByRole('dialog', { name: '历史记录' })
  for (const label of ['调整图标顺序', '批量改名 4 枚图标', '删除 4 枚图标', '批量更新 2 枚图标']) {
    await expect(history).toContainText(label)
  }
  await page.screenshot({ path: path('restored', 'history.png') })
  await button(page, '收起历史').click()
  const panel = await openExport(page)
  const all = panel.getByRole('radio', { name: '全部 ' + files.length })
  await expect(all).toBeChecked()
  const picker = panel.getByRole('combobox', { name: '当前标记集' })
  await expect(picker).toHaveValue(second.project.activeMarkSetId)
  await panel.getByRole('radio', { name: '已标记 2' }).check()
  await page.getByRole('searchbox', { name: '搜索图标' }).fill(':marked')
  const [home, , mail, , left] = current(second)
  for (const [label, file, icon] of [['网站内测', 'website', mail], ['后台内测', 'admin', left]] as const) {
    await picker.selectOption({ label })
    await expect(grid).toHaveText(['home', icon.name])
    const zip = path('restored', file + '.zip')
    await record(label + ' SVG', page.getByText(/正在打包/),
      () => download(page, button(page, '导出 SVG ZIP'), zip))
    await checkDelivery(page, zip, [home, icon], 'svg', settings.prefix)
  }
  await all.check()
  await saved(page)
}

// 新版接手首版样本会生成 v2 备份。逐项核对标记归属、空整理信息和整棵历史。
function expectedRestored(second: Backup): Backup {
  if (second.version !== 1 || legacyBuild) return second
  return {
    ...second, version: 2,
    project: { ...second.project, activeMarkSetId: 'default' },
    history: {
      ...second.history,
      nodes: second.history.nodes.map(node => ({ ...node, markSets: [{ id: 'default', name: '默认标记集' }] })),
    },
    icons: second.icons.map(({ marked, ...icon }: Icon & { marked?: boolean }) => ({
      ...icon, markSetIds: marked ? ['default'] : [], tags: [], note: '',
    })),
  }
}

async function resume(page: Page, file: string, second: Backup) {
  await list(page)
  await expect(project(page)).toHaveCount(0)
  await record('恢复项目', page.getByText(/正在检查项目备份|正在检查图形/), async () => {
    await page.getByLabel('选择项目备份').setInputFiles(file)
    await expect(project(page)).toBeVisible({ timeout: 60_000 })
  })
  expect(await backup(page, 'before-export')).toEqual(second)
  await project(page).click()
  const restoredId = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('project')
  expect(restoredId).toBeTruthy()
  expect(restoredId).not.toBe(second.project.sourceId)
  if (workbench) await verifyRestoredWorkbench(page, second)
  if (!legacyBuild) await button(page, '生成图标').click()
  await button(page, '连接模型').click()
  const dialog = page.getByRole('dialog')
  for (const label of ['服务地址', '模型名', 'API Key']) await expect(dialog.getByLabel(label)).toHaveValue('')
  await expect(dialog.getByText('本页还没有发送请求。')).toBeVisible()
  await button(page, '关闭').click()
  if (legacyBuild) await button(page, '生成图标').click()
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
  if (first.version === 1) {
    expect(current(first)).toEqual(files.map(({ name, buffer }, index) => ({
      name: name.slice(0, -4), svg: buffer.toString(), marked: index === 0 || index === 3,
      codepoint: 0xf001 + index, id: first.project.codepoints[0xf001 + index],
    })))
    return
  }
  const sets = first.history.nodes[first.history.current].markSets
  expect(sets.map(set => set.name)).toEqual(['网站内测', '后台内测'])
  expect(first.project.activeMarkSetId).toBe(sets[1].id)
  expect(current(first).slice(4, 8).map(icon => icon.name)).toEqual(['arrow-left', 'arrow-right', 'arrow-up', 'arrow-down'])
  expect(current(first)).toEqual(files.map(({ name, buffer }, index) => ({
    name: name.slice(0, -4), svg: buffer.toString(),
    markSetIds: [
      ...([0, 3].includes(index) ? ['default'] : []),
      ...([0, 4].includes(index) ? [sets[1].id] : []),
    ],
    tags: index === 0 ? ['首页内测'] : [],
    note: index === 0 ? '交接前核对烟囱' : '',
    codepoint: 0xf001 + index, id: first.project.codepoints[0xf001 + index],
  })))
}

test('官网两次交付与干净 Edge 接手', async () => {
  if (full) {
    expect(build, '工作台计时只用本机全新项目').toBeFalsy()
    expect(test.info().config.workers, '工作台计时请单独使用 --workers=1').toBe(1)
  }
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
    const second = supplied ?? await readBackup('second')
    expect(second.version).toBe(workbench ? 2 : 1)
    expect(second.project.order).toHaveLength(files.length)
    expect(second.project.exportSettings).toEqual(settings)
    expect(current(second).some(icon => icon.codepoint === 0xf003)).toBe(false)
    expect(second.project.codepoints[0xf003]).toBeTruthy()
    const expected = expectedRestored(second)
    await visit(clean, async function restore(page) { await resume(page, input, expected) })
    await visit(clean, continueWork)
    if (!handoff) await visit(source, async function recheck(page) { await backup(page, 'source-intact') })
    await verifyHandoff(expected)
  } finally {
    if (dirname(profiles) === tmpdir()) await rm(profiles, { recursive: true, maxRetries: 5 })
    if (timed()) {
      const sample = files.map(({ name, buffer }, i) => ({
        name: name.slice(0, -4), svg: buffer.toString(), codepoint: 0xf001 + i,
      }))
      await writeFile(path('timings.json'), JSON.stringify({
        inputs: files.length, bytes: files.reduce((n, { buffer }) => n + buffer.length, 0),
        sha256: hash('sha256', JSON.stringify(sample)), measurements,
      }, null, 2))
    }
  }
})
