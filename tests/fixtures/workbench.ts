import type { Page } from '@playwright/test'

export function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
