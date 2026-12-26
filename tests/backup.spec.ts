import { addTag, setNote } from './fixtures/iconMetadata'
import { openExport } from './fixtures/delivery'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { button } from './fixtures/workbench'
import { strFromU8, unzipSync } from 'fflate'

async function list(page: Page) {
  await expect(page.getByText('已保存到本机', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
}

async function add(page: Page, names: string[]) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles(names.map((name, index) => ({
    name: name + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="${index % 14 + 1}"/></svg>`),
  })))
  await button(page, '确认入库').click()
}

async function backup(page: Page, name: string, filename = 'project.json') {
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })
  const download = row.getByRole('button', { name: '下载项目备份' })
  await expect(download).toBeVisible()
  const pending = page.waitForEvent('download')
  await download.click()
  const path = test.info().outputPath(filename)
  await (await pending).saveAs(path)
  await expect(row).toContainText('已发起下载')
  return { path, data: JSON.parse(await readFile(path, 'utf8')) }
}

test('单个项目下载 v2 备份，明确记录当前图标和历史，排除临时选中与模型连接', async ({ page }) => {
  await page.goto('/')
  await add(page, ['home', 'mail'])
  await button(page, '标记 home').click()
  await button(page, '查看 mail').click()
  await button(page, '生成图标').click()
  await button(page, '连接模型').click()
  await page.getByLabel('服务地址').fill('https://private.example/v1')
  await page.getByLabel('模型名').fill('private-model')
  await page.getByLabel('API Key').fill('private-key')
  await button(page, '保存连接').click()
  await button(page, '关闭').click()
  const sourceId = new URLSearchParams(new URL(page.url()).hash.slice(1)).get('project')
  await list(page)
  const { data } = await backup(page, '未命名项目')
  const [home, mail] = data.icons
  expect(home.id).not.toBe(mail.id)
  const markSets = [{ id: 'default', name: '默认标记集' }]
  expect(data).toEqual({
    kind: 'iconkiln.project', version: 2,
    project: {
      sourceId, name: '未命名项目', color: 'orange', activeMarkSetId: 'default', order: [2, 1],
      exportSettings: { scope: 'all', prefix: '', suffix: '', codepointSuffix: false },
      codepoints: { [0xf001]: home.id, [0xf002]: mail.id },
    },
    icons: [
      { id: expect.any(String), name: 'home', svg: expect.stringContaining('r="1"'), codepoint: 0xf001, markSetIds: [], tags: [], note: '' },
      { id: expect.any(String), name: 'mail', svg: expect.stringContaining('r="2"'), codepoint: 0xf002, markSetIds: [], tags: [], note: '' },
      { ...home, markSetIds: ['default'] },
    ],
    history: { current: 2, nodes: [
      { parent: null, redo: 1, markSets, order: [] },
      { parent: 0, redo: 2, markSets, order: [0, 1] },
      { parent: 1, redo: null, markSets, order: [2, 1] },
    ] },
  })
  expect(JSON.stringify(data)).not.toContain('private')
})

const original = ['home', 'Home', ...Array.from({ length: 22 }, (_, i) => 'item' + i)]

async function rename(page: Page, name: string) {
  await button(page, '编辑项目').click()
  await page.getByLabel('项目名称').fill(name)
  await page.getByRole('radio', { name: '蓝色' }).check()
  await button(page, '保存更改').click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

test('干净 Edge 恢复后按标记和码位后缀交付，重做、切分支和新增时保留原归属', async ({ page, browser }) => {
  await page.goto('/')
  await add(page, original)
  await button(page, '标记 home').click()
  await button(page, '标记 Home').click()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByRole('radio', { name: '已标记' }).check()
  await page.getByLabel('文件名前缀').fill('ui-')
  await page.getByLabel('文件名后缀').fill('-24')
  await page.getByLabel(/追加码位后缀/).check()
  await add(page, ['gone'])
  await button(page, '查看 gone').click()
  await button(page, '删除图标').click()
  await add(page, ['branch'])
  await button(page, '撤销').click()
  await add(page, ['redo'])
  await button(page, '撤销').click()
  const sourceUrl = page.url()
  await list(page)
  await rename(page, '官网')
  const { path, data } = await backup(page, '官网')

  const clean = await browser.newPage()
  await clean.goto('/')
  await list(clean)
  const picker = clean.getByLabel('选择项目备份')
  await expect(picker).toBeAttached()
  await picker.setInputFiles(path)
  await expect(clean.getByRole('row', { name: /官网/ })).toContainText('24 枚图标')
  await clean.reload()
  expect((await backup(clean, '官网', 'restored.json')).data).toEqual(data)
  await clean.getByRole('link', { name: '官网', exact: true }).click()
  await expect(clean.getByRole('heading', { name: '官网' })).toBeVisible()
  await expect(clean).not.toHaveURL(sourceUrl)
  await expect(clean.getByRole('img', { name: '蓝色' })).toBeVisible()
  await expect(clean.getByRole('button', { name: /导出设置/ })).toContainText('已标记 2')
  await openExport(clean)
  const pending = clean.waitForEvent('download')
  await button(clean, '导出 SVG ZIP').click()
  const zip = test.info().outputPath('restored.zip')
  await (await pending).saveAs(zip)
  const files = unzipSync(await readFile(zip))
  const first = 'ui-home-24-U0xF001.svg'
  const second = 'ui-Home-24-U0xF002.svg'
  expect(Object.keys(files).sort()).toEqual(['icons.json', second, first])
  expect(strFromU8(files[first])).toContain('r="1"')
  expect(strFromU8(files[second])).toContain('r="2"')

  await button(clean, '重做').click()
  await expect(button(clean, '查看 redo')).toBeVisible()
  await button(clean, '历史记录').click()
  await clean.getByRole('button', { name: /入库 branch/ }).click()
  await button(clean, '查看 branch').click()
  const detail = clean.getByRole('region', { name: '图标详情' })
  await expect(detail).toContainText('U+F01A')
  await button(clean, '撤销').click()
  await add(clean, ['fresh'])
  await button(clean, '查看 fresh').click()
  await expect(detail).toContainText('U+F01C')
  await clean.close()
})

test('30 枚原项目改名后选择和拖入同一份 24 枚备份，三个项目互不覆盖', async ({ page }) => {
  await page.goto('/')
  await add(page, original)
  await list(page)
  await rename(page, '官网')
  const { path } = await backup(page, '官网')
  await page.getByRole('link', { name: '官网' }).click()
  await add(page, ['a', 'b', 'c', 'd', 'e', 'f'])
  await list(page)
  await rename(page, '新官网')

  const first = '官网（恢复副本）'
  const second = '官网（恢复副本 2）'
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await page.getByLabel('选择项目备份').setInputFiles(path)
  await expect(link(first)).toBeVisible()
  const dataTransfer = await page.evaluateHandle(json => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([json], 'renamed.txt'))
    return transfer
  }, await readFile(path, 'utf8'))
  await page.getByRole('main').dispatchEvent('dragover', { dataTransfer })
  await page.getByRole('main').dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()
  await expect(link(second)).toBeVisible()
  const ids = await page.getByRole('table').getByRole('link').evaluateAll(links => links.map(link => link.getAttribute('href')))
  expect(new Set(ids).size).toBe(3)

  await link(first).click()
  await add(page, ['another'])
  await list(page)
  await page.reload()
  for (const [name, count] of [['新官网', 30], [first, 25], [second, 24]] as const) {
    const row = page.getByRole('row').filter({ has: link(name) })
    await expect(row).toContainText(count + ' 枚图标')
  }
})

async function reject(page: Page, data: unknown, message: RegExp) {
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await expect(page.getByRole('alert')).toContainText(message)
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(1)
}

test('随包 JSON 引导到工作台，高版本或缺少设置的项目备份不能恢复', async ({ page }) => {
  await page.goto('/')
  await add(page, ['home'])
  await openExport(page)
  const pending = page.waitForEvent('download')
  await button(page, '导出 SVG ZIP').click()
  const zip = test.info().outputPath('icons.zip')
  await (await pending).saveAs(zip)
  const bundle = unzipSync(await readFile(zip))
  await list(page)
  const { data } = await backup(page, '未命名项目')
  await reject(page, JSON.parse(strFromU8(bundle['icons.json'])), /随包 JSON.*工作台/)
  await reject(page, { ...data, version: 3 }, /新版/)
  await reject(page, { ...data, project: { ...data.project, sourceId: 'a' } }, /来源/)
  await reject(page, { ...data, project: { ...data.project, aiInstructions: { grant: true } } }, /项目 AI 指令/)
  data.project.exportSettings = { ...data.project.exportSettings, grant: true }
  await reject(page, data, /设置/)
  delete data.project.exportSettings
  await reject(page, data, /项目.*字段/)
  await page.reload()
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['未命名项目'])
})

test('任何分支的码位转移、重名、无效引用或图形损坏都阻止整份恢复', async ({ page }) => {
  await page.goto('/')
  await add(page, ['home', 'mail'])
  await add(page, ['old'])
  await button(page, '撤销').click()
  await button(page, '标记 home').click()
  await list(page)
  const { data } = await backup(page, '未命名项目')
  const bad = structuredClone(data)
  bad.project.codepoints[0xf003] = bad.icons[0].id
  await reject(page, bad, /码位记录/)
  bad.project = data.project
  bad.icons[2].codepoint = 0xf001
  await reject(page, bad, /码位归属/)
  bad.icons[2] = { ...data.icons[2], name: 'home' }
  await reject(page, bad, /历史 #2.*重名/)
  bad.icons[2] = { ...data.icons[2], svg: '<svg><script/></svg>' }
  await reject(page, bad, /历史 #2.*old.*图形/)
  bad.icons[2] = { ...data.icons[2], svg: data.icons[2].svg + ' ' }
  await reject(page, bad, /库内 SVG/)
  bad.icons = data.icons
  bad.history.current = 1
  await reject(page, bad, /当前位置/)
  bad.history.current = data.history.current
  bad.history.nodes[2].parent = 2
  await reject(page, bad, /历史 #2.*父/)
  bad.history.nodes[2] = data.history.nodes[2]
  bad.history.nodes[1].redo = 0
  await reject(page, bad, /重做/)
  await page.reload()
  expect((await backup(page, '未命名项目', 'unchanged.json')).data).toEqual(data)
})

test('同名空项目仍有独立起点，保留可选逐图标类设置', async ({ page, browser }) => {
  await page.goto('/')
  await list(page)
  const { data } = await backup(page, '未命名项目')
  expect(data.history).toEqual({ current: 0, nodes: [
    { parent: null, redo: null, order: [], markSets: [{ id: 'default', name: '默认标记集' }] },
  ] })
  data.project.exportSettings.perIconClass = true
  const other = await browser.newPage()
  await other.goto('/')
  await list(other)
  await other.getByLabel('选择项目备份').setInputFiles({
    name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  const name = '未命名项目（恢复副本）'
  const copy = await backup(other, name, 'empty-copy.json')
  expect(copy.data.project.exportSettings.perIconClass).toBe(true)
  await other.getByRole('link', { name, exact: true }).click()
  await expect(button(other, '撤销')).toBeDisabled()
  await expect(button(other, '重做')).toBeDisabled()
  await other.close()
})

test('恢复 v2 后保留当前标记集和各步整理信息，只交付当前集的图标', async ({ page, browser }) => {
  await page.goto('/')
  await add(page, ['home', 'mail'])
  await button(page, '标记 home').click()
  await list(page)
  const { data } = await backup(page, '未命名项目')
  const id = 'c5ce1620-c120-4474-b1b4-b8d9d4c1cc30'
  const { nodes } = data.history
  data.project.name = '维护组'
  data.project.activeMarkSetId = id
  data.project.exportSettings.scope = 'marked'
  nodes[1].markSets.push({ id, name: '内部后台' })
  nodes[2].markSets.push({ id, name: '内部后台' })
  data.icons[1].markSetIds = [id]
  data.icons[1].tags = ['信封', '消息']
  data.icons[1].note = '仅内部使用\r\n下一版确认'

  const clean = await browser.newPage()
  await clean.goto('/')
  await list(clean)
  await clean.getByLabel('选择项目备份').setInputFiles({
    name: 'v2.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  const link = clean.getByRole('link', { name: '维护组' })
  await expect(link).toBeVisible()
  await link.click()
  await expect(button(clean, '标记 home')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(clean, '标记 mail')).toHaveAttribute('aria-pressed', 'true')
  await button(clean, '查看 mail').click()
  await expect(button(clean, '移除标签 信封')).toBeVisible()
  const note = clean.getByRole('textbox', { name: '备注' })
  await expect(note).toHaveValue('仅内部使用\n下一版确认')
  await note.press('Tab')
  await expect(clean.getByRole('button', { name: /导出设置/ })).toContainText('内部后台')
  await openExport(clean)
  const pending = clean.waitForEvent('download')
  await button(clean, '导出 SVG ZIP').click()
  const path = test.info().outputPath('admin.zip')
  await (await pending).saveAs(path)
  const files = unzipSync(await readFile(path))
  expect(Object.keys(files).sort()).toEqual(['icons.json', 'mail.svg'])
  expect(strFromU8(files['mail.svg'])).toBe(data.icons[1].svg)
  expect(JSON.parse(strFromU8(files['icons.json']))).toEqual({
    kind: 'iconkiln.icons', version: 1,
    icons: [{ name: 'mail', file: 'mail.svg', svg: data.icons[1].svg, codepoint: 0xf002 }],
  })
  await list(clean)
  expect((await backup(clean, '维护组', 'copy.json')).data).toEqual(data)
  await clean.close()
})

test('删除整个选区只记一次实际数量，撤销后备份中的身份、顺序、图形、码位及整理信息完整', async ({ page }) => {
  await page.goto('/')
  const names = ['arrow-left', 'arrow-right', 'arrow-up', 'arrow-down', 'mail']
  await add(page, names)
  await list(page)
  const { data } = await backup(page, '未命名项目')
  data.project.name = '箭头'
  data.icons[0].markSetIds = ['default']
  data.icons[1].note = '仅供内部使用'
  data.icons[2].tags = ['方向', '向上']
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'arrows.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  const copy = '箭头（恢复副本）'
  await page.getByRole('link', { name: copy, exact: true }).click()
  await button(page, '查看 arrow-left').dragTo(button(page, '查看 arrow-up'))
  await page.getByRole('searchbox', { name: '搜索图标' }).fill('down | right | up')
  await expect(page.getByRole('toolbar', { name: '选区' })).toContainText('匹配 3 · 已选 3')
  await button(page, '删除图标').click()
  await expect(page.getByRole('dialog', { name: '删除 3 枚图标？' })).toContainText('其中 1 枚不在当前搜索结果中')
  await button(page, '确认删除').click()
  await expect(button(page, '删除图标')).toBeDisabled()
  await button(page, '清空搜索').click()
  const grid = page.getByRole('button', { name: /^查看 / })
  await expect(grid).toHaveText(['arrow-down', 'mail'])
  await button(page, '历史记录').click()
  const history = page.getByRole('dialog', { name: '历史记录' })
  await expect(history.getByRole('button', { name: /删除 3 枚图标/ })).toBeDisabled()
  await page.keyboard.press('Escape')
  await button(page, '撤销').click()
  await expect(grid).toHaveText(names)
  await expect(button(page, '标记 arrow-left')).toHaveAttribute('aria-pressed', 'true')
  await list(page)
  const { data: restored } = await backup(page, copy, 'restored.json')
  expect(restored.project.order).toEqual(data.project.order)
  expect(restored.project.codepoints).toEqual(data.project.codepoints)
  expect(restored.icons).toEqual(data.icons)
})

test('改名、单枚替换和按名称匹配替换保留各自标签与备注，备份恢复后仍可逐步撤销', async ({ page, browser }) => {
  await page.goto('/')
  await add(page, ['home', 'home-outline'])
  await button(page, '查看 home-outline').click()
  await addTag(page, '线框')
  await button(page, '查看 home').click()
  await addTag(page, '首页')
  await addTag(page, '房子')
  await setNote(page, '导航专用')
  await button(page, '标记 home').click()
  await button(page, '改名').click()
  await page.getByLabel('图标名称').fill('house')
  await button(page, '确认改名').click()
  await button(page, '替换图形').click()
  await page.getByLabel('SVG 源码').fill('<svg viewBox="0 0 24 24"><rect width="12" height="12"/></svg>')
  await button(page, '确认替换').click()
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: 'house.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg viewBox="0 0 24 24"><path d="M0 0L24 0L0 24Z"/></svg>'),
  })
  await page.getByLabel('按名称匹配替换').check()
  await button(page, '确认入库').click()
  await expect(button(page, '查看 house')).toHaveAttribute('aria-pressed', 'true')
  await list(page)
  await rename(page, '导航')
  const { path, data } = await backup(page, '导航')

  const clean = await browser.newPage()
  await clean.goto('/')
  await list(clean)
  await clean.getByLabel('选择项目备份').setInputFiles(path)
  expect((await backup(clean, '导航', 'restored.json')).data).toEqual(data)
  await clean.getByRole('link', { name: '导航' }).click()
  const search = clean.getByRole('searchbox', { name: '搜索图标' })
  await search.fill('房子')
  await button(clean, '查看 house').click()
  const details = clean.getByRole('region', { name: '图标详情' })
  for (const [name, shape] of [['house', 'path'], ['house', 'rect'], ['house', 'circle'], ['home', 'circle']]) {
    await expect(button(clean, '查看 ' + name)).toHaveAttribute('aria-pressed', 'true')
    await expect(button(clean, '标记 ' + name)).toHaveAttribute('aria-pressed', 'true')
    await expect(details).toContainText('U+F001')
    await expect(button(clean, '移除标签 首页')).toBeVisible()
    await expect(details.getByLabel('备注')).toHaveValue('导航专用')
    expect(decodeURIComponent((await details.getByRole('img').getAttribute('src'))!)).toContain('<' + shape)
    if (name === 'house') await button(clean, '撤销').click()
  }
  await search.fill('线框')
  await button(clean, '查看 home-outline').click()
  await expect(details).toContainText('U+F002')
  await expect(details.getByLabel('备注')).toHaveValue('')
  await clean.close()
})
