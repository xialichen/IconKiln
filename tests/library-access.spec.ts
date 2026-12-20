import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { configureModel, key, test } from './generation-service'

async function openPanel(page: Page) {
  await page.getByRole('button', { name: '生成图标' }).click()
  return page.getByRole('region', { name: '候选区' })
}

test('授权只记住当前项目和连接，切换后隔离，项目备份与恢复副本不携带授权', async ({ page, service }) => {
  await configureModel(page, service)
  const panel = await openPanel(page)
  const allow = panel.getByRole('button', { name: '允许按需查阅当前项目图标库' })
  const revoke = panel.getByRole('button', { name: '撤回查库授权' })
  await expect(panel).toContainText(service.address + '/chat/completions')
  await expect(panel).toContainText('fixture-model')
  await expect(panel).toContainText('仅本次任务')
  await expect(allow).toBeVisible()
  await allow.click()
  await expect(revoke).toBeVisible()

  async function change(address: string, model: string) {
    await page.getByRole('button', { name: '连接模型' }).click()
    const dialog = page.getByRole('dialog', { name: '模型连接' })
    await dialog.getByLabel('服务地址').fill(address)
    await dialog.getByLabel('模型名').fill(model)
    await dialog.getByRole('button', { name: '保存连接' }).click()
    await dialog.getByRole('button', { name: '关闭' }).click()
  }
  await change(service.address, 'other-model')
  await expect(allow).toBeVisible()
  await change(service.address + '/other', 'fixture-model')
  await expect(allow).toBeVisible()
  await change(service.address, 'fixture-model')
  await expect(revoke).toBeVisible()
  await page.reload()
  await openPanel(page)
  await expect(revoke).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载项目备份' }).click()
  const backup = test.info().outputPath('project.json')
  await (await download).saveAs(backup)
  const text = await readFile(backup, 'utf8')
  for (const value of [key, service.address, 'fixture-model']) expect(text).not.toContain(value)
  await page.getByLabel('选择项目备份').setInputFiles(backup)
  await page.getByRole('link', { name: /恢复副本/ }).click()
  await openPanel(page)
  await expect(allow).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByRole('link', { name: '未命名项目', exact: true }).click()
  await openPanel(page)
  await revoke.click()
  await page.reload()
  await openPanel(page)
  await expect(allow).toBeVisible()
  expect(service.requests).toHaveLength(0)
})
