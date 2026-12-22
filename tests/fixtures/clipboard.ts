import type { Page } from '@playwright/test'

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
