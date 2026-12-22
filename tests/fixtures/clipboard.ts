import { expect, type Page } from '@playwright/test'
import { button } from './workbench'

// 在打开工作台前安装。复制仍通过 Clipboard API，内容只存在当前页面。
export async function isolateClipboard(page: Page) {
  await page.addInitScript(() => {
    let text = ''
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(value: string) { text = value },
        async readText() { return text },
      },
    })
  })
}

export async function copySvg(page: Page, name: string) {
  await button(page, '查看 ' + name).click()
  const toolbar = page.getByRole('toolbar', { name: '选区' })
  await toolbar.getByRole('button', { name: '复制 SVG' }).click()
  await expect(toolbar.getByText('已复制')).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}
