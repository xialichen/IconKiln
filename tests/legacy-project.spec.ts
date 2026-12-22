import { openExport } from './fixtures/delivery'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import type { BackupFile } from '../src/projects/backup'

// 用 a411279 的 Edge 工作台实际下载。#3 起有两条分支，重做指向取消 home 标记的 #5。
const fixture = 'tests/fixtures/legacy-project.json'
const projectName = '旧版官网'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const open = (page: Page) => page.getByRole('link', { name: projectName, exact: true }).click()

async function list(page: Page) {
  await expect(page.getByText('已保存到本机', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
}

async function backup(page: Page) {
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: projectName, exact: true }) })
  await expect(row).toContainText('2 枚图标')
  const pending = page.waitForEvent('download')
  await row.getByRole('button', { name: '下载项目备份' }).click()
  const path = test.info().outputPath('upgraded.json')
  await (await pending).saveAs(path)
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  return { data, path }
}

async function expectMarks(page: Page, home: boolean, mail: boolean) {
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', String(home))
  await expect(button(page, '标记 mail')).toHaveAttribute('aria-pressed', String(mail))
}

async function verifyBranches(page: Page) {
  await expectMarks(page, true, false)
  await button(page, '重做').click()
  await expectMarks(page, false, false)
  await button(page, '重做').click()
  await expectMarks(page, false, true)
  await button(page, '撤销').click()
  await expectMarks(page, false, false)
  await button(page, '历史记录').click()
  await page.getByRole('button', { name: /#4.*标记 mail/ }).click()
  await expectMarks(page, true, true)
  await button(page, '撤销').click()
  await expectMarks(page, true, false)
  await expect(page.getByText('已保存到本机', { exact: true })).toBeVisible()
  await page.reload()
  await button(page, '重做').click()
  await expectMarks(page, true, true)
}

async function verifyZip(page: Page, filename: string, expected: { name: string; svg: string; codepoint: number }) {
  await openExport(page)
  const pending = page.waitForEvent('download')
  await button(page, '导出 SVG ZIP').click()
  const zip = test.info().outputPath(filename + '.zip')
  await (await pending).saveAs(zip)
  const files = unzipSync(await readFile(zip))
  expect(Object.keys(files).sort()).toEqual(['icons.json', filename])
  const { name, svg, codepoint } = expected
  expect(strFromU8(files[filename])).toBe(svg)
  expect(JSON.parse(strFromU8(files['icons.json']))).toEqual({
    kind: 'iconkiln.icons', version: 1, icons: [{ name, svg, codepoint, file: filename }],
  })
}

test('恢复 v1 分支备份后按原范围交付，带新版备份到干净 Edge 接续重做和切换分支', async ({ page, browser }) => {
  const source = await readFile(fixture, 'utf8')
  const old = JSON.parse(source)
  await page.goto('/')
  await list(page)
  await page.getByLabel('选择项目备份').setInputFiles(fixture)
  const { data, path } = await backup(page)
  expect(await readFile(fixture, 'utf8')).toBe(source)
  expect(data.version).toBe(2)
  expect(data.project).toEqual({ ...old.project, activeMarkSetId: 'default' })
  expect(data.history.current).toBe(3)
  expect(data.history.nodes.map(({ markSets, ...node }) => node)).toEqual(old.history.nodes)
  for (const node of data.history.nodes) expect(node.markSets).toEqual([{ id: 'default', name: '默认标记集' }])
  expect(data.icons.map(({ markSetIds, note, tags, ...icon }) => icon)).toEqual(
    old.icons.map(({ marked, ...icon }: { marked: boolean }) => icon))
  expect(data.icons.map(icon => icon.markSetIds)).toEqual([[], [], [], ['default'], ['default'], [], ['default']])
  for (const icon of data.icons) expect(icon).toMatchObject({ tags: [], note: '' })
  await open(page)
  await expect(page).not.toHaveURL(new RegExp(old.project.sourceId))
  await expect(page.getByRole('button', { name: /导出设置/ })).toContainText(/默认标记集.*已标记 1/)
  await verifyZip(page, 'ui-home-U0xF001.svg', old.icons[0])

  const clean = await browser.newPage()
  await clean.goto('/')
  await list(clean)
  await clean.getByLabel('选择项目备份').setInputFiles(path)
  await open(clean)
  await expect(clean).not.toHaveURL(page.url())
  await verifyZip(clean, 'ui-home-U0xF001.svg', old.icons[0])
  await verifyBranches(clean)
  await clean.close()
})

type LegacyFile = {
  project: Omit<BackupFile['project'], 'activeMarkSetId'>
  icons: { id: string; name: string; codepoint: number; svg: string; marked?: boolean }[]
  history: { current: number; nodes: { parent: number | null; redo: number | null; order: number[] }[] }
}

// 按旧版 IndexedDB 格式准备项目；图标对象在各步历史中共享。后续只从工作台与下载文件核对。
async function seedV1(page: Page, source: LegacyFile, variant?: 'large' | 'missingIcon' | 'missingStep') {
  await page.goto('/THIRD-PARTY.txt')
  await page.evaluate(({ source: { project, icons, history }, variant }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('iconkiln', 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('projects', { keyPath: 'id' })
      const { sourceId: id, order, ...settings } = project
      const nodes = history.nodes.map(({ order, ...node }) => ({ ...node, icons: order.map(i => icons[i]) }))
      if (variant === 'missingIcon') delete nodes[4].icons[1]
      if (variant === 'missingStep') delete nodes[4]
      store.add({
        ...settings, id, createdAt: 1680000000000, updatedAt: 1720000000000, revision: 12,
        icons: order.map(i => icons[i]), history: { current: history.current, nodes },
      })
      if (variant === 'large') {
        // 一次入库 40,001 枚，再改 49 次标记，展开后为 2,000,050 条。沿用旧版的对象共享。
        const all = Array.from({ length: 40_001 }, (_, i) => ({
          id: crypto.randomUUID(), name: 'icon-' + i, codepoint: 0xf0000 + i, svg: icons[0].svg,
        }))
        const steps = [{ parent: null, redo: 1, icons: [] }, ...Array.from({ length: 50 }, (_, i) => ({
          parent: i, redo: i === 49 ? null : i + 2, icons: [{ ...all[0], marked: !!(i % 2) }, ...all.slice(1)],
        }))]
        store.add({
          ...settings, id: crypto.randomUUID(), name: '大图标库', createdAt: 1680000000000, updatedAt: 1720000000000,
          revision: 51, codepoints: Object.fromEntries(all.map(icon => [icon.codepoint, icon.id])),
          icons: steps[50].icons, history: { current: 50, nodes: steps },
        })
      }
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => { request.result.close(); resolve() }
  }), { source, variant })
}

test('旧库超过备份历史上限时仍可完整升级并打开其他项目，只在下载该库备份时提示超限', async ({ page }) => {
  const old: LegacyFile = JSON.parse(await readFile(fixture, 'utf8'))
  await seedV1(page, old, 'large')
  await page.goto('/')
  const large = page.getByRole('row', { name: /大图标库/ })
  await expect(large).toContainText('40001 枚图标', { timeout: 15_000 })
  await large.getByRole('button', { name: '下载项目备份' }).click()
  await expect(large).toContainText(/未下载备份.*历史 #50.*超过 200 万.*已保留全部内容/)
  await open(page)
  await expectMarks(page, true, false)
})

test('旧本机项目按未标记范围交付，保持原身份、停用码位和分支位置', async ({ page }) => {
  const old: LegacyFile = JSON.parse(await readFile(fixture, 'utf8'))
  old.project.exportSettings.scope = 'unmarked'
  delete old.icons[1].marked
  await seedV1(page, old)
  await page.goto('/#project=' + old.project.sourceId)
  await expect(page.getByRole('button', { name: /导出设置/ })).toContainText(/默认标记集.*未标记 1/)
  await verifyZip(page, 'ui-mail-U0xF002.svg', old.icons[1])
  await list(page)
  const { data } = await backup(page)
  expect(data.project).toEqual({ ...old.project, activeMarkSetId: 'default' })
  expect(data.history.current).toBe(3)
  expect(data.history.nodes.map(({ markSets, ...node }) => node)).toEqual(old.history.nodes)
  expect(data.icons[1]).toEqual({ ...old.icons[1], markSetIds: [], tags: [], note: '' })
  await open(page)
  await verifyBranches(page)
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: 'fresh.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(old.icons[2].svg),
  })
  await button(page, '确认入库').click()
  await button(page, '查看 fresh').click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F004')
})

test('本机旧库升级写入中断后，重试能从原版本恢复所有历史分支', async ({ page }) => {
  const old: LegacyFile = JSON.parse(await readFile(fixture, 'utf8'))
  await seedV1(page, old)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('interrupted')) return
    const update = IDBCursor.prototype.update
    IDBCursor.prototype.update = function (...args) {
      const result = update.apply(this, args)
      sessionStorage.setItem('interrupted', '1')
      result.addEventListener('success', () => result.transaction!.abort())
      return result
    }
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText(/升级中断.*已保留原有项目/)
  expect(await page.evaluate(async () => (await indexedDB.databases()).find(db => db.name === 'iconkiln')?.version)).toBe(1)
  await button(page, '重试').click()
  const { data } = await backup(page)
  expect(data.history.current).toBe(old.history.current)
  expect(data.history.nodes.map(({ markSets, ...node }) => node)).toEqual(old.history.nodes)
  await open(page)
  await verifyBranches(page)
})

test('旧本机项目的非当前分支损坏或缺少停用码位归属时，升级整体回滚并说明原因', async ({ browser }) => {
  for (const failure of [
    '码位归属', '历史 #4', '标记', '历史 #4 的「mail」图形有误', '无法完整保留库内 SVG',
    '图标的字段', '历史 #4的字段', '项目的字段', '历史 #4的图标缺失', '历史 #4缺失',
  ]) {
    const page = await browser.newPage()
    const old: LegacyFile = JSON.parse(await readFile(fixture, 'utf8'))
    if (failure === '码位归属') delete old.project.codepoints[0xf003]
    if (failure === '历史 #4') old.history.nodes[4].parent = 4
    if (failure === '标记') Object.assign(old.icons[4], { marked: 'false' })
    if (failure === '历史 #4 的「mail」图形有误') old.icons[4].svg = '<svg/>'
    if (failure === '无法完整保留库内 SVG') old.icons[4].svg += ' '
    if (failure === '图标的字段') Object.assign(old.icons[4], { note: '保留此备注', tags: ['首页'] })
    if (failure === '历史 #4的字段') Object.assign(old.history.nodes[4], { markSets: [] })
    if (failure === '项目的字段') Object.assign(old.project, { activeMarkSetId: 'web' })
    const variant = failure === '历史 #4的图标缺失' ? 'missingIcon' : failure === '历史 #4缺失' ? 'missingStep' : undefined
    await seedV1(page, old, variant)
    await page.goto('/')
    await expect(page.getByRole('alert')).toContainText(failure)
    await expect(page.getByRole('alert')).toContainText('已保留原有项目')
    await expect(button(page, '重试')).toBeEnabled()
    await expect(page.getByRole('table')).toHaveCount(0)
    expect(await page.evaluate(async () => (await indexedDB.databases()).find(db => db.name === 'iconkiln')?.version)).toBe(1)
    await page.close()
  }
})

test('原范围为当前选中且无标记时，恢复和重开都显示空选区与空的默认标记集', async ({ page }) => {
  const old: LegacyFile = JSON.parse(await readFile(fixture, 'utf8'))
  old.project.exportSettings.scope = 'selected'
  old.icons = old.icons.slice(0, 2)
  old.project.order = [0, 1]
  old.history = { current: 0, nodes: [{ parent: null, redo: null, order: [0, 1] }] }
  await page.goto('/')
  await list(page)
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...old, version: 1 })),
  })
  await open(page)
  const settings = page.getByRole('button', { name: /导出设置/ })
  for (const action of ['恢复', '重开']) {
    await expect(settings, action).toContainText('当前选中 0')
    await openExport(page)
    await expect(button(page, '导出 SVG ZIP')).toBeDisabled()
    await expectMarks(page, false, false)
    await expect(page.getByRole('combobox', { name: '当前标记集' })).toHaveAttribute('title', /默认标记集/)
    await expect(page.getByRole('radio', { name: /已标记.*0/ })).not.toBeChecked()
    await expect(button(page, '撤销')).toBeDisabled()
    if (action === '恢复') {
      await button(page, '查看 home').click()
      await expect(settings).toContainText('当前选中 1')
      await page.reload()
    }
  }
})
