import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import type { BackupFile } from '../src/projects/backup'
import { isolateClipboard } from './fixtures/clipboard'
import { checkDelivery, openExport } from './fixtures/delivery'
import { addTag, home, local, organizeHome, setNote } from './fixtures/iconMetadata'
import { importSvgFiles, pasteSvg } from './fixtures/importSvg'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function download(page: Page, control: Locator, file: string, suggested?: string) {
  const pending = page.waitForEvent('download')
  await control.click()
  const result = await pending
  if (suggested) expect(result.suggestedFilename()).toBe(suggested)
  const path = test.info().outputPath(file)
  await result.saveAs(path)
  return path
}

async function backup(page: Page, file: string) {
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const path = await download(page, button(page, '下载项目备份'), file)
  return JSON.parse(await readFile(path, 'utf8')) as BackupFile
}

async function checkLocalHome(page: Page) {
  const search = page.getByRole('searchbox', { name: '搜索图标' })
  await search.fill(local.tag)
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveText(['home'])
  await button(page, '查看 home').click()
  await expect(button(page, '移除标签 ' + local.alias)).toBeVisible()
  await expect(page.getByRole('textbox', { name: '备注' })).toHaveValue(local.note)
  await expect(page.getByRole('combobox', { name: '当前标记集' })
    .getByRole('option', { selected: true })).toHaveText(local.set)
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F001')
  await search.clear()
}

test('重开和恢复后仍可按标签找到 home，保留备注、标记、历史与停用码位', async ({ page }, info) => {
  await importSvgFiles(page, ['home', 'mail', 'retired'])
  await button(page, '查看 retired').click()
  await button(page, '删除图标').click()
  await organizeHome(page)
  await page.reload()
  await checkLocalHome(page)
  const original = await backup(page, 'project.json')
  const { project, icons } = original
  expect(icons[project.order[0]]).toEqual({
    ...home, id: project.codepoints[0xf001], tags: [local.tag, local.alias],
    note: local.note, markSetIds: [project.activeMarkSetId],
  })
  expect(icons.find(icon => icon.name === 'retired')).toMatchObject({ id: project.codepoints[0xf003], codepoint: 0xf003 })
  await page.getByLabel('选择项目备份').setInputFiles(info.outputPath('project.json'))
  const copy = page.getByRole('row', { name: /恢复副本/ })
  const path = await download(page, copy.getByRole('button', { name: '下载项目备份' }), 'restored.json')
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
    ...original, project: { ...project, name: '未命名项目（恢复副本）' },
  })
  await copy.getByRole('link').click()
  await checkLocalHome(page)
  await button(page, '撤销').click()
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'false')
  await button(page, '重做').click()
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
  await pasteSvg(page, 'next', home.svg)
  await button(page, '查看 next').click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F004')
})

test('快速复制四种格式和单枚、多枚下载只取公开内容', async ({ page }, info) => {
  await isolateClipboard(page)
  await importSvgFiles(page, ['home', 'mail'])
  await organizeHome(page)
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  const format = toolbar.getByRole('combobox', { name: '复制格式' })
  const quick = toolbar.getByRole('button', { name: /快速下载/ })
  async function copy(label: string) {
    await format.selectOption({ label })
    await toolbar.getByRole('button', { name: /^复制/ }).click()
    return page.evaluate(() => navigator.clipboard.readText())
  }
  async function copySelection() {
    return {
      svg: await copy('SVG'), name: await copy('名称'),
      character: await copy('字体字符'), uri: await copy('Data URI'),
    }
  }
  const single = await copySelection()
  const prefix = 'data:image/svg+xml;charset=utf-8,'
  expect(single.svg).toBe(home.svg)
  expect(single.name).toBe('home')
  expect(single.character).toBe('\uF001')
  expect(decodeURIComponent(single.uri)).toBe(prefix + home.svg)
  const file = await download(page, quick, 'home.svg', 'home.svg')
  expect(await readFile(file, 'utf8')).toBe(home.svg)

  await button(page, '查看 home').dragTo(button(page, '查看 mail'))
  const mail = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="4"></circle></svg>'
  const both = await copySelection()
  await writeFile(info.outputPath('clipboard.json'), JSON.stringify({ single, both }, null, 2))
  expect(both.svg).toBe(home.svg + '\n\n' + mail)
  expect(both.name).toBe('home mail')
  expect(both.character).toBe('\uF001 \uF002')
  expect(both.uri.split('\n').map(decodeURIComponent)).toEqual([prefix + home.svg, prefix + mail])
  const path = await download(page, quick, 'quick.zip', 'icons.zip')
  const zip = unzipSync(await readFile(path))
  expect(Object.keys(zip).sort()).toEqual(['home.svg', 'mail.svg'])
  expect(strFromU8(zip['home.svg'])).toBe(home.svg)
  expect(strFromU8(zip['mail.svg'])).toBe(mail)
})

test('按标记集交付三种包，只含 home 的图形、码位和公开名称', async ({ page }) => {
  test.setTimeout(60_000)
  await importSvgFiles(page, ['home', 'mail'])
  await button(page, '查看 home').click()
  const panel = await openExport(page)
  await panel.getByRole('radio', { name: '当前选中 1' }).check()
  await button(page, '图标字体').click()
  await page.getByRole('checkbox', { name: '为每枚图标生成 CSS 类' }).check()
  const combined = '下载组合包（SVG + 字体）'
  await expect(button(page, combined)).toBeEnabled({ timeout: 30_000 })
  const control = await download(page, button(page, combined), 'control.zip', 'icons.zip')
  const clean = unzipSync(await readFile(control))

  await organizeHome(page)
  await button(page, '查看 mail').click()
  await panel.getByRole('radio', { name: '已标记 1' }).check()
  await expect(page.getByRole('button', { name: /^导出设置/ })).toContainText(local.set)
  for (const [kind, name] of [['svg', '导出 SVG ZIP'], ['font', '下载字体 ZIP'], ['both', combined]] as const) {
    const zip = await download(page, button(page, name), kind + '.zip', 'icons.zip')
    await checkDelivery(page, zip, [home], kind)
    // 随包 JSON 由 checkDelivery 按包型逐字段核对。其余文件和整理前的对照逐字节相同，包括压缩字体。
    const files = unzipSync(await readFile(zip))
    for (const [file, bytes] of Object.entries(files)) {
      if (file === 'icons.json') continue
      const original = kind === 'both' ? file : kind + '/' + file
      expect(bytes, file).toEqual(clean[original])
    }
  }
})

test('随包 JSON 回导新增不带整理信息，按名称匹配替换只更新目标项目的图形', async ({ page, browser }, info) => {
  const source = await browser.newPage()
  await importSvgFiles(source, ['home', 'mail'])
  await organizeHome(source)
  const panel = await openExport(source)
  await panel.getByRole('radio', { name: '已标记 1' }).check()
  const zip = await download(source, button(source, '导出 SVG ZIP'), 'source.zip', 'icons.zip')
  await checkDelivery(source, zip, [home], 'svg')
  await source.close()

  // 反转入库顺序，让目标 home 的图形和码位都不同于来源项目。
  await importSvgFiles(page, ['mail', 'home'])
  await button(page, '查看 home').click()
  await addTag(page, '目标标签-2760')
  await setNote(page, '目标备注-3462')
  await button(page, '标记 home').click()
  const before = await backup(page, 'before.json')
  const [mail, target] = before.project.order.map(i => before.icons[i])
  expect(target).toMatchObject({
    name: 'home', codepoint: 0xf002, svg: expect.stringContaining('r="4"'),
    tags: ['目标标签-2760'], note: '目标备注-3462', markSetIds: ['default'],
  })
  await page.getByRole('link', { name: '未命名项目' }).click()
  for (const replace of [false, true]) {
    await button(page, '导入 SVG').click()
    await page.getByLabel('选择文件').setInputFiles(info.outputPath('source', 'icons.json'))
    await page.getByLabel('按名称匹配替换').setChecked(replace)
    await expect(page.getByRole('dialog')).toContainText(replace ? '替换 home' : '新增 home1')
    await button(page, '确认入库').click()
    await expect(page.getByText('已保存到本机')).toBeVisible()
  }
  const after = await backup(page, 'after.json')
  expect(after.project.order.map(i => after.icons[i])).toEqual([
    mail, { ...target, svg: home.svg },
    {
      name: 'home1', svg: home.svg, id: after.project.codepoints[0xf003], codepoint: 0xf003,
      tags: [], note: '', markSetIds: [],
    },
  ])
  for (const text of Object.values(local)) expect(JSON.stringify(after)).not.toContain(text)
})
