import { openExport } from './fixtures/delivery'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'

const circle = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>'
const square = '<svg viewBox="0 0 24 24"><rect width="24" height="24"/></svg>'

function file(name: string, contents: string) {
  return { name, mimeType: name.endsWith('.svg') ? 'image/svg+xml' : 'application/json', buffer: Buffer.from(contents) }
}

async function select(page: Page, files: ReturnType<typeof file>[] | string) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles(files)
  return dialog
}

async function add(page: Page, files: ReturnType<typeof file>[]) {
  await page.goto('/')
  const dialog = await select(page, files)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

async function manifest(page: Page, button: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click()
  const zip = test.info().outputPath('delivery.zip')
  await (await pending).saveAs(zip)
  const files = unzipSync(await readFile(zip))
  const path = test.info().outputPath('icons.json')
  await writeFile(path, files['icons.json'])
  return path
}

async function verify(page: Page, name: string, codepoint: string, shape: string) {
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText(codepoint)
  const src = await details.getByRole('img').getAttribute('src')
  expect(decodeURIComponent(src!)).toContain('<' + shape)
}

test('从 SVG ZIP 找回仅交付的一枚图标，默认按库名追加数字并分配本项目的新码位', async ({ page }) => {
  await add(page, [file('home.svg', circle), file('star.svg', square)])
  await page.getByRole('button', { name: '查看 home' }).click()
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel('文件名前缀').fill('ui-')
  await page.getByRole('radio', { name: '当前选中' }).check()
  const path = await manifest(page, '导出 SVG ZIP')
  const dialog = await select(page, path)
  await expect(dialog.getByLabel('按名称匹配替换')).not.toBeChecked()
  await expect(dialog).toContainText('新增 home1')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('3 枚图标')).toBeVisible()
  await verify(page, 'home', 'U+F001', 'circle')
  await verify(page, 'star', 'U+F002', 'rect')
  await verify(page, 'home1', 'U+F003', 'circle')
})

test('混合导入逐项检查，跳过损坏项和不能拆分的文件，仅采用勾选的处理结果', async ({ page }) => {
  const requests: string[] = []
  await page.context().route('https://assets.invalid/**', route => {
    requests.push(route.request().url())
    return route.abort()
  })
  await add(page, [file('home.svg', circle), file('mail.svg', circle)])
  const badge = square.replace('</svg>', '<image href="https://assets.invalid/icon.svg"/></svg>')
  const symbols = '<svg><symbol id="a"><circle r="5"/></symbol><symbol id="b"><rect width="4" height="4"/></symbol></svg>'
  const json = JSON.stringify({ kind: 'iconkiln.icons', version: 1, icons: [
    { name: 'home', codepoint: 0xf00a, svg: badge },
    { name: 'mail', codepoint: 0xf00b, svg: badge },
    { name: 'broken', codepoint: 0xf00c, svg: null },
    { name: 'empty', codepoint: 0xf00d, svg: '<svg/>' },
    { name: 'many', codepoint: 0xf00e, svg: symbols },
    { name: 'star', codepoint: 0xf001, svg: circle },
  ] })
  const dialog = await select(page, [
    file('renamed.svg', '\uFEFF' + ' '.repeat(1024) + json),
    file('damaged.json', json.slice(0, -1)),
    file('duplicate.json', json.replace('{', '{"icons":[],')),
    file('extra.svg', square),
  ])
  await dialog.getByLabel('按名称匹配替换').check()
  const row = (label: string) => dialog.getByRole('listitem').filter({ hasText: label })
  await expect(row('home')).toContainText(/待确认.*外部图片/)
  await expect(row('mail')).toContainText(/待确认.*外部图片/)
  await expect(row('broken')).toContainText(/跳过.*SVG/)
  await expect(row('empty')).toContainText(/跳过.*空白/)
  await expect(row('many')).toContainText(/跳过.*单枚/)
  await expect(row('damaged.json')).toContainText(/跳过.*JSON/)
  await expect(row('duplicate.json')).toContainText(/跳过.*重复字段/)
  await expect(dialog.getByRole('status')).toContainText(/新增 2.*替换 0.*跳过 5.*待确认 2/)
  const preview = await row('home').getByRole('img', { name: '处理后预览' }).getAttribute('src')
  expect(decodeURIComponent(preview!)).not.toContain('assets.invalid')
  await row('home').getByRole('checkbox').check()
  await expect(row('home')).toContainText('替换 home')
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(page.getByText('4 枚图标')).toBeVisible()
  await verify(page, 'home', 'U+F001', 'rect')
  await verify(page, 'mail', 'U+F002', 'circle')
  await verify(page, 'star', 'U+F003', 'circle')
  await verify(page, 'extra', 'U+F004', 'rect')
  expect(requests).toEqual([])
})

async function backup(page: Page, filename: string) {
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载项目备份' }).click()
  const path = test.info().outputPath(filename)
  await (await pending).saveAs(path)
  await page.getByRole('link', { name: '未命名项目' }).click()
  // 片段跳转会再触发整页重载。等工作台就绪后再在新文档中创建拖放数据。
  await expect(page.getByRole('region', { name: '图标库' })).toBeVisible()
  return JSON.parse(await readFile(path, 'utf8'))
}

test('误选项目备份时指引恢复入口，拒绝未知类型、版本及损坏结构，项目设置和历史不变', async ({ page }) => {
  await add(page, [file('home.svg', circle)])
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel('文件名前缀').fill('ui-')
  const before = await backup(page, 'before.json')
  const valid = { kind: 'iconkiln.icons', version: 1, icons: [{ name: 'star', codepoint: 0xf008, svg: square }] }
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  for (const [data, reason] of [
    [before, /项目备份.*项目列表.*恢复项目/],
    [{ ...valid, kind: 'other' }, /类型/],
    [{ ...valid, version: 2 }, /版本.*新版/],
    [{ ...valid, version: '1' }, /版本/],
    [{ ...valid, icons: {} }, /图标列表/],
  ] as const) {
    await dialog.getByLabel('选择文件').setInputFiles([file('icons.json', JSON.stringify(data))])
    await expect(dialog.getByRole('alert')).toContainText(reason)
    await expect(dialog.getByRole('button', { name: '确认入库' })).toBeDisabled()
  }
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.reload()
  expect(await backup(page, 'after.json')).toEqual(before)
})

test('大小写同名回导时默认追加数字，撤销后按名称只更新原两枚', async ({ page }) => {
  await add(page, [file('search.svg', circle), file('Search.svg', square), file('mail.svg', circle)])
  const before = await backup(page, 'original.json')
  const state = (data: typeof before) => data.project.order.map((index: number) => data.icons[index])
  const [lower, upper, mail] = state(before)
  await page.getByRole('button', { name: /导出设置/ }).click()
  await page.getByLabel(/追加码位后缀/).check()
  await page.getByRole('radio', { name: '当前选中' }).check()
  await page.getByRole('button', { name: '查看 Search', exact: true }).click()
  await page.getByRole('button', { name: '查看 search', exact: true }).click({ modifiers: ['ControlOrMeta'] })
  const path = await manifest(page, '导出 SVG ZIP')
  const items = JSON.parse(await readFile(path, 'utf8'))
  expect(items.icons.map((icon: { file: string }) => icon.file)).toEqual(['search-U0xF001.svg', 'Search-U0xF002.svg'])
  const dialog = await select(page, path)
  await expect(dialog.getByLabel('按名称匹配替换')).not.toBeChecked()
  await expect(dialog.getByRole('status')).toContainText(/新增 2.*替换 0.*跳过 0/)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const added = await backup(page, 'added.json')
  expect(state(added)).toEqual([
    lower, upper, mail,
    { ...lower, id: expect.any(String), name: 'search1', codepoint: 0xf004 },
    { ...upper, id: expect.any(String), name: 'Search1', codepoint: 0xf005 },
  ])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  items.icons[0].svg = upper.svg
  items.icons[1].svg = lower.svg
  await select(page, [file('changed.json', JSON.stringify(items))])
  await dialog.getByLabel('按名称匹配替换').check()
  await expect(dialog.getByRole('status')).toContainText(/新增 0.*替换 2.*跳过 0/)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  const changed = await backup(page, 'changed.json')
  expect(state(changed)).toEqual([{ ...lower, svg: upper.svg }, { ...upper, svg: lower.svg }, mail])
  expect(changed.project.codepoints).toEqual(added.project.codepoints)
})

for (const button of ['下载字体 ZIP', '下载组合包']) {
  test(button + ' 后拖回随包 JSON，按名称匹配只换图，保留标记、身份和本项目的码位', async ({ page, browser }) => {
    test.slow()
    await add(page, [file('home.svg', square), file('mail.svg', circle)])
    await openExport(page)
    await page.getByRole('button', { name: '图标字体' }).click()
    const path = await manifest(page, button)
    const contents = await readFile(path, 'utf8')
    const [home, mail] = JSON.parse(contents).icons
    expect(home.file).toBe(button === '下载字体 ZIP' ? undefined : 'svg/home.svg')

    const target = await browser.newPage()
    await add(target, [file('keep.svg', circle), file('home.svg', circle)])
    await target.getByRole('button', { name: '标记 home' }).click()
    const before = await backup(target, 'before.json')
    const library = target.getByRole('region', { name: '图标库' })
    const homeMark = library.getByRole('button', { name: '标记 home', exact: true })
    await expect(homeMark).toHaveAttribute('aria-pressed', 'true')
    const dataTransfer = await target.evaluateHandle(json => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([json], 'delivery.txt'))
      return transfer
    }, contents)
    await library.dispatchEvent('drop', { dataTransfer })
    await dataTransfer.dispose()
    const dialog = target.getByRole('dialog')
    await dialog.getByLabel('按名称匹配替换').check()
    await expect(dialog.getByRole('status')).toContainText(/新增 1.*替换 1.*跳过 0/)
    await expect(dialog).toContainText(/当前项目.*码位/)
    await dialog.getByRole('button', { name: '确认入库' }).click()
    await expect(target.getByText('已保存到本机')).toBeVisible()
    await target.reload()
    await verify(target, 'keep', 'U+F001', 'circle')
    await verify(target, 'home', 'U+F002', 'rect')
    await expect(homeMark).toHaveAttribute('aria-pressed', 'true')
    await verify(target, 'mail', 'U+F003', 'circle')
    const after = await backup(target, 'after.json')
    const current = after.project.order.map((i: number) => after.icons[i])
    expect(current).toEqual([
      before.icons[before.project.order[0]],
      { ...before.icons[before.project.order[1]], svg: home.svg },
      { id: expect.any(String), name: 'mail', codepoint: 0xf003, markSetIds: [], tags: [], note: '', svg: mail.svg },
    ])
    expect(after.history.nodes).toHaveLength(before.history.nodes.length + 1)
    await target.close()
  })
}
