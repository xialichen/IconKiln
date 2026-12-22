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
