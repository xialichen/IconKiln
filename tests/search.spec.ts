import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { importSvgFiles } from './fixtures/importSvg'

const arrows = ['arrow-left', 'arrow-right', 'arrow-up', 'arrow-down']
const sample = [...arrows, 'home', 'home-outline', 'mail', 'box', 'menu', 'star', 'sun', 'cloud']

function search(page: Page) {
  return page.getByRole('searchbox', { name: '搜索图标' })
}

function toolbar(page: Page) {
  return page.getByRole('toolbar', { name: '选区' })
}

async function exportSelection(page: Page) {
  await page.getByRole('button', { name: /导出设置/ }).click()
  await expect(page.getByRole('radio', { name: '当前选中' })).toBeVisible()
  await page.getByRole('radio', { name: '当前选中' }).check()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 SVG ZIP' }).click()
  return unzipSync(await readFile(await (await pending).path()))
}

test('名称按关键词筛选，竖线分隔的多个词命中任意一个就显示', async ({ page }) => {
  await importSvgFiles(page, sample)
  const icons = page.getByRole('button', { name: /^查看 / })
  await expect(icons).toHaveCount(12)
  await expect(search(page)).toBeVisible()
  await search(page).fill('arrow')
  await expect(toolbar(page)).toContainText('匹配 4')
  await expect(icons).toHaveText(arrows)
  await search(page).fill('home | mail')
  await expect(toolbar(page)).toContainText('匹配 3')
  await expect(icons).toHaveText(['home', 'home-outline', 'mail'])
})

test('换词保留原选区，主动选中搜索结果才替换整批', async ({ page }) => {
  await importSvgFiles(page, sample)
  const choose = toolbar(page).getByRole('button', { name: '选中搜索结果' })
  const highlighted = page.getByRole('button', { name: /^查看 /, pressed: true })
  await search(page).fill('arrow')
  await expect(choose).toBeEnabled()
  await choose.click()
  await expect(highlighted).toHaveText(arrows)
  await search(page).fill('home | mail')
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 4')
  await expect(highlighted).toHaveCount(0)
  await choose.click()
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 3')
  await search(page).clear()
  await expect(toolbar(page)).toContainText('匹配 12 · 已选 3')
  await expect(highlighted).toHaveText(['home', 'home-outline', 'mail'])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
})

test('匹配和选区同为三枚时只高亮交集，导出和点击数量找回完整选区', async ({ page }) => {
  await importSvgFiles(page, sample)
  await page.getByRole('button', { name: '查看 arrow-left' })
    .dragTo(page.getByRole('button', { name: '查看 arrow-up' }))
  await search(page).fill('down | right | up')
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 3')
  await expect(toolbar(page)).not.toContainText(/隐藏|未匹配|筛选外/)
  const icons = page.getByRole('button', { name: /^查看 / })
  await expect(icons).toHaveText(['arrow-right', 'arrow-up', 'arrow-down'])
  const highlighted = page.getByRole('button', { name: /^查看 /, pressed: true })
  await expect(highlighted).toHaveText(['arrow-right', 'arrow-up'])
  const files = await exportSelection(page)
  expect(Object.keys(files).sort()).toEqual(['arrow-left.svg', 'arrow-right.svg', 'arrow-up.svg', 'icons.json'])
  const selected = toolbar(page).getByRole('button', { name: '已选 3' })
  await expect(selected).toBeVisible()
  await selected.click()
  await expect(search(page)).toHaveValue(':selected')
  await expect(icons).toHaveText(['arrow-left', 'arrow-right', 'arrow-up'])
  await expect(highlighted).toHaveCount(3)
})

test('按当前标记集和选区筛选，清空搜索时显示全库并保留选区', async ({ page }) => {
  await importSvgFiles(page, sample)
  await page.getByRole('button', { name: '标记 home', exact: true }).click()
  await page.getByRole('button', { name: '标记 mail' }).click()
  await page.getByRole('button', { name: '查看 arrow-left' }).click()
  const icons = page.getByRole('button', { name: /^查看 / })
  await search(page).fill(':marked')
  await expect(icons).toHaveText(['home', 'mail'])
  await page.getByRole('button', { name: '标记 mail' }).click()
  await expect(icons).toHaveText(['home'])
  await search(page).fill(':selected')
  await expect(icons).toHaveText(['arrow-left'])
  const clear = page.getByRole('button', { name: '清空搜索' })
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(search(page)).toHaveValue('')
  await expect(icons).toHaveText(sample)
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true })).toHaveText(['arrow-left'])
})

test('单选改名后不再匹配，保留搜索，仍能按原身份导出和找回', async ({ page }) => {
  await importSvgFiles(page, sample)
  await search(page).fill('arrow-left')
  const left = page.getByRole('button', { name: '查看 arrow-left' })
  await left.click()
  await expect(toolbar(page)).toContainText('匹配 1 · arrow-left')
  await left.press('Enter')
  const field = page.getByRole('textbox', { name: '图标名称' })
  await field.fill('back')
  await field.press('Enter')
  await expect(search(page)).toHaveValue('arrow-left')
  await expect(page.getByRole('button', { name: /^查看 / })).toHaveCount(0)
  await expect(toolbar(page)).toContainText('匹配 0 · 已选 1')
  await expect(toolbar(page).getByRole('button', { name: '选中搜索结果' })).toBeDisabled()
  await expect(page.getByText('没有匹配的图标')).toBeVisible()
  const files = await exportSelection(page)
  expect(Object.keys(files).sort()).toEqual(['back.svg', 'icons.json'])
  const svg = strFromU8(files['back.svg'])
  expect(svg).toContain('r="3"')
  expect(JSON.parse(strFromU8(files['icons.json'])).icons).toEqual([
    { name: 'back', file: 'back.svg', codepoint: 0xf001, svg },
  ])
  await toolbar(page).getByRole('button', { name: '已选 1' }).click()
  await expect(search(page)).toHaveValue(':selected')
  await expect(toolbar(page)).toContainText('匹配 1 · back')
  await expect(page.getByRole('button', { name: '查看 back', pressed: true })).toBeVisible()
})

test('在 :selected 中重新框选，拖动期间不会提前移走待选图标', async ({ page }) => {
  await importSvgFiles(page, sample)
  await search(page).fill('arrow')
  await toolbar(page).getByRole('button', { name: '选中搜索结果' }).click()
  await toolbar(page).getByRole('button', { name: '已选 4' }).click()
  const left = page.getByRole('button', { name: '查看 arrow-left' })
  const up = page.getByRole('button', { name: '查看 arrow-up' })
  const { x, y, width, height } = (await up.boundingBox())!
  await left.hover()
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(toolbar(page)).toContainText('匹配 3 · 已选 3')
  await expect(page.getByRole('button', { name: /^查看 /, pressed: true }))
    .toHaveText(['arrow-left', 'arrow-right', 'arrow-up'])
})
