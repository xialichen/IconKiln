import { expect, type Page } from '@playwright/test'

export async function addTag(page: Page, tag: string) {
  const field = page.getByRole('textbox', { name: '标签', exact: true })
  await expect(field).toBeVisible()
  await field.fill(tag)
  await field.press('Enter')
  await expect(page.getByRole('button', { name: '移除标签 ' + tag.trim(), exact: true })).toBeVisible()
}

export async function setNote(page: Page, note: string) {
  const field = page.getByRole('textbox', { name: '备注', exact: true })
  await expect(field).toBeVisible()
  await field.fill(note)
  await field.press('Tab')
}

export const home = {
  name: 'home', codepoint: 0xf001,
  svg: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="3"></circle></svg>',
}

// 只有第一条标签会被用作模型工具的查询词，其他三处独有文本只在本地输入。
export const local = {
  tag: '私有检索词-6941', alias: '内部别名-4157', note: '内部说明-9003', set: '内部交付组-8352',
}

export async function organizeHome(page: Page) {
  await page.getByRole('button', { name: '查看 home', exact: true }).click()
  await addTag(page, local.tag)
  await addTag(page, local.alias)
  await setNote(page, local.note)
  await page.getByRole('button', { name: '新建标记集' }).click()
  await page.getByLabel('标记集名称').fill(local.set)
  await page.getByRole('button', { name: '创建标记集' }).click()
  await page.getByRole('button', { name: '标记 home', exact: true }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}
