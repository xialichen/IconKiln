import { expect, type Page } from '@playwright/test'

export async function importSvgFiles(page: Page, names: string[]) {
  await page.goto('/')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  await page.getByLabel('选择文件').setInputFiles(names.map((name, index) => ({
    name: name + '.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from(`<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="${index + 3}"/></svg>`),
  })))
  await page.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}

export async function pasteSvg(page: Page, name: string, source: string) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill(source)
  await dialog.getByLabel('图标名称').fill(name)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
}
