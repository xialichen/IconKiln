import { expect, type Locator, type Page } from '@playwright/test'

// 大批图片解码可能推迟自动化进程读取 DOM。在页面自己的动画帧测量首个可见状态。
export async function saveFeedback(page: Page) {
  return page.evaluate(() => new Promise<number>(resolve => {
    window.addEventListener('click', () => {
      const start = performance.now()
      function frame() {
        const saving = [...document.querySelectorAll('[role=status], [aria-live=polite]')].some(node =>
          /保存中|上次导入/.test(node.textContent ?? '') && node.checkVisibility())
        const elapsed = Math.ceil(performance.now() - start)
        if (saving || elapsed > 1000) resolve(elapsed)
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }, { capture: true, once: true })
  }))
}

// 用与工作台相同的可见文案记录首次反馈。等待下载事件时也计入点击前的可操作性检查。
export async function measure(label: string, feedback: Locator | Promise<number>, action: () => Promise<void>) {
  const start = performance.now()
  let first: number | undefined
  const visible = 'waitFor' in feedback ? feedback.first().waitFor({ state: 'visible', timeout: 1200 })
    .then(() => Math.ceil(performance.now() - start)) : feedback
  void visible.then(ms => { first = ms }).catch(() => {})
  await action()
  const ms = Math.ceil(performance.now() - start)
  const feedbackMs = first ?? ms
  console.log(label, { ms, feedbackMs })
  expect.soft(feedbackMs, label + ' 反馈').toBeLessThanOrEqual(1000)
  return { ms, feedbackMs }
}

export async function editHome(page: Page) {
  const select = page.getByRole('button', { name: '查看 home', exact: true })
  await select.click()
  await expect(select).toHaveAttribute('aria-pressed', 'true')
  const details = page.getByRole('region', { name: '图标详情' })
  await expect(details).toContainText('U+F001')
  const preview = details.getByRole('img', { name: 'home' })
  await expect(preview).toBeVisible()
  await preview.evaluate(img => (img as HTMLImageElement).decode())
  await details.getByRole('button', { name: '改名', exact: true }).click()
  const input = details.getByLabel('图标名称')
  await input.fill('house')
  await expect(input).toHaveValue('house')
}
