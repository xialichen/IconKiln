import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { isolateClipboard } from './fixtures/clipboard'
import { openExport } from './fixtures/delivery'
import { pasteSvg } from './fixtures/importSvg'
import { configureModel, deliver, test } from './generation-service'

const up = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L22 10H2Z" fill="#125599"></path></svg>'
const down = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 22L22 14H2Z" fill="#995511"></path></svg>'

function toolbar(page: Page) {
  return page.getByRole('toolbar', { name: '选区' })
}

async function chooseArrows(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  await page.getByLabel('选择文件').setInputFiles([
    ['arrow-up.svg', up], ['arrow-down.svg', down], ['box.svg', '<svg><rect width="100" height="100"/></svg>'],
  ].map(([name, svg]) => ({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(svg) })))
  await page.getByRole('button', { name: '确认入库' }).click()
  await page.getByRole('button', { name: '查看 arrow-up' }).dragTo(page.getByRole('button', { name: '查看 arrow-down' }))
  await page.getByRole('searchbox', { name: '搜索图标' }).fill('arrow-up | box')
  await expect(toolbar(page)).toContainText('匹配 2 · 已选 2')
}

test.beforeEach(async ({ page }) => { await isolateClipboard(page) })

test('选区中的两枚库内 SVG 各保留完整根元素，中间只空一行', async ({ page }) => {
  await chooseArrows(page)
  const copy = toolbar(page).getByRole('button', { name: '复制 SVG' })
  await expect(copy).toBeEnabled()
  await copy.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(up + '\n\n' + down)
})

test('复制名称只取完整选区，用空格分隔，不改常规导出、选区和历史', async ({ page }) => {
  await chooseArrows(page)
  await page.getByRole('button', { name: '标记 box' }).click()
  const panel = await openExport(page)
  const marked = panel.getByRole('radio', { name: '已标记 1', exact: true })
  await marked.check()
  await panel.getByLabel('文件名前缀').fill('web-')

  const format = toolbar(page).getByRole('combobox', { name: '复制格式' })
  await expect(format).toBeEnabled()
  await format.selectOption({ label: '名称' })
  await toolbar(page).getByRole('button', { name: '复制名称' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('arrow-up arrow-down')
  await expect(marked).toBeChecked()
  await expect(panel.getByRole('list', { name: '文件名预览' })).toContainText('web-box.svg')
  await expect(page.getByRole('searchbox')).toHaveValue('arrow-up | box')
  await toolbar(page).getByRole('button', { name: '已选 2' }).click()
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(['arrow-up', 'arrow-down'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(panel.getByRole('radio', { name: '已标记 0', exact: true })).toBeChecked()
})

test('复制字体字符保留基本平面和补充平面的码位，字符间只有一个空格', async ({ page }) => {
  const old = JSON.parse(await readFile('tests/fixtures/legacy-project.json', 'utf8'))
  old.project.codepoints[0xf1234] = old.project.codepoints[0xf002]
  delete old.project.codepoints[0xf002]
  for (const icon of old.icons) if (icon.name === 'mail') icon.codepoint = 0xf1234
  await page.goto('/')
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByLabel('选择项目备份').setInputFiles({
    name: 'supplementary.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)),
  })
  await page.getByRole('link', { name: '旧版官网' }).click()
  const mail = page.getByRole('button', { name: '查看 mail' })
  await mail.click()
  await expect(page.getByRole('region', { name: '图标详情' })).toContainText('U+F1234')
  await page.getByRole('button', { name: '查看 home' }).dragTo(mail)
  const format = toolbar(page).getByRole('combobox', { name: '复制格式' })
  await expect(format.getByRole('option', { name: '字体字符' })).toBeAttached()
  await format.selectOption({ label: '字体字符' })
  await toolbar(page).getByRole('button', { name: '复制字体字符' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('\uF001 \u{F1234}')
})

test('复制 Data URI 后每行都是一张独立图片，只画出对应的上箭头或下箭头', async ({ page }) => {
  await chooseArrows(page)
  const format = toolbar(page).getByRole('combobox', { name: '复制格式' })
  await expect(format.getByRole('option', { name: 'Data URI' })).toBeAttached()
  await format.selectOption({ label: 'Data URI' })
  await toolbar(page).getByRole('button', { name: '复制 Data URI' }).click()
  await expect(toolbar(page).getByText('已复制')).toBeVisible()
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split('\n')
  expect(lines).toEqual([expect.stringMatching(/^data:image\/svg\+xml/), expect.stringMatching(/^data:image\/svg\+xml/)])
  const pixels = await page.evaluate(async sources => Promise.all(sources.map(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0, 24, 24)
    return [6, 18].map(y => [...ctx.getImageData(12, y, 1, 1).data])
  })), lines)
  expect(pixels).toEqual([
    [[18, 85, 153, 255], [0, 0, 0, 0]],
    [[0, 0, 0, 0], [153, 85, 17, 255]],
  ])
})

async function startPendingCopy(page: Page) {
  await chooseArrows(page)
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => new Promise<void>((_, reject) => {
      window.addEventListener('deny-copy', () => reject(new DOMException('拒绝写入', 'NotAllowedError')), { once: true })
    })
  })
  await toolbar(page).getByRole('button', { name: '复制 SVG' }).click()
  return () => page.evaluate(() => window.dispatchEvent(new Event('deny-copy')))
}

test('剪贴板写入待定时撤销唯一一批入库，空库中仍能手动取回原选区的 SVG', async ({ page }) => {
  const deny = await startPendingCopy(page)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByText('图标库还是空的')).toBeVisible()
  await deny()
  const dialog = page.getByRole('dialog', { name: '手动复制 SVG' })
  await expect(dialog.getByRole('textbox', { name: '复制内容' })).toHaveValue(up + '\n\n' + down)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await expect(dialog).toBeHidden()
})

test('剪贴板拒绝时即使已经改选，也能手动取回本次准备的全部原文', async ({ page }) => {
  const deny = await startPendingCopy(page)
  await page.getByRole('button', { name: '查看 box' }).click()
  await deny()
  const dialog = page.getByRole('dialog', { name: '手动复制 SVG' })
  await expect(dialog).toContainText('无法写入剪贴板')
  const text = dialog.getByRole('textbox', { name: '复制内容' })
  await expect(text).toBeFocused()
  await expect(text).toHaveValue(up + '\n\n' + down)
  expect(await text.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)))
    .toBe(up + '\n\n' + down)
  await text.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(['box'])
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('')
})

test('单选复制库内 SVG，候选只有确认替换后才能复制到', async ({ page, service }) => {
  await configureModel(page, service)
  await pasteSvg(page, 'arrow-up', up)
  await page.getByRole('button', { name: '查看 arrow-up' }).click()
  service.replies.push(deliver({ name: 'flipped', svg: down }))
  await page.getByRole('button', { name: 'AI 修改' }).click()
  const panel = page.getByRole('region', { name: '候选区' })
  await panel.getByLabel('图标需求').fill('改成向下的箭头')
  await panel.getByRole('button', { name: '生成修改稿' }).click()
  await expect(panel.getByRole('img', { name: '当前候选 flipped' })).toBeVisible()
  const copy = toolbar(page).getByRole('button', { name: '复制 SVG' })
  await copy.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(up)
  await panel.getByRole('button', { name: '替换 arrow-up' }).click()
  await copy.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(down)
})
