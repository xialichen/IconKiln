import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { BackupFile } from '../src/projects/backup'

// Playwright 默认关闭往返缓存。让 Edge 自行冻结并恢复文档。
test.use({ launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } })

const svg = '<svg viewBox="0 0 24 24"><rect width="18" height="18"/></svg>'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function prepare(page: Page, name: string) {
  await button(page, '导入 SVG').click()
  await page.getByLabel('选择文件').setInputFiles({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  const submit = button(page, '确认入库')
  await expect(submit).toBeEnabled()
  return submit
}

async function backup(page: Page, file = 'local.json') {
  const download = page.waitForEvent('download')
  await button(page, '下载项目备份').click()
  const path = test.info().outputPath(file)
  await (await download).saveAs(path)
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  return { path, names: data.project.order.map(index => data.icons[index].name) }
}

test('两页同时确认，仅一页保存成功，另一页能备份自己的改动并主动加载最新版', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const other = await context.newPage()
  await other.goto(page.url())
  const [home, mail] = await Promise.all([prepare(page, 'home'), prepare(other, 'mail')])
  await Promise.all([home.click(), mail.click()])

  const tabs = [page, other]
  const conflict = (tab: Page) => tab.getByText(/另一.*已修改/)
  await expect.poll(async () => (await Promise.all(tabs.map(tab => conflict(tab).isVisible()))).filter(Boolean).length)
    .toBe(1)
  const [winner, loser, saved, local] = await conflict(page).isVisible()
    ? [other, page, 'mail', 'home'] as const
    : [page, other, 'home', 'mail'] as const
  await expect(winner.getByText('已保存到本机')).toBeVisible()
  await expect(loser.getByText('已保存到本机')).toHaveCount(0)
  await expect(button(loser, '查看 ' + local)).toBeVisible()
  await expect(button(loser, '查看 ' + saved)).toHaveCount(0)
  expect((await backup(loser)).names).toEqual([local])
  await expect(conflict(loser)).toBeVisible()
  await winner.reload()
  await expect(button(winner, '查看 ' + saved)).toBeVisible()
  await expect(button(winner, '查看 ' + local)).toHaveCount(0)

  await button(loser, '加载最新版').click()
  await expect(button(loser, '查看 ' + saved)).toBeVisible()
  await expect(button(loser, '查看 ' + local)).toHaveCount(0)
  await expect(loser.getByText('已保存到本机')).toBeVisible()
})

test('另一页删除项目后，旧页能备份已确认图标但不能复活原项目', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const url = page.url()
  const pending = await prepare(page, 'kept')
  const list = await context.newPage()
  await list.goto('/')
  await button(list, '删除项目').click()
  await button(list, '确认删除').click()
  await expect(list.getByText('还没有项目')).toBeVisible()
  await pending.click()
  await expect(page.getByRole('alert')).toContainText('已删除此项目')
  await expect(button(page, '加载最新版')).toHaveCount(0)
  const file = await backup(page)
  expect(file.names).toEqual(['kept'])
  await list.goto(url)
  await expect(list.getByText('还没有项目')).toBeVisible()
  await list.getByLabel('选择项目备份').setInputFiles(file.path)
  await list.getByRole('link', { name: '未命名项目' }).click()
  await expect(list).not.toHaveURL(url)
  await expect(button(list, '查看 kept')).toBeVisible()
})

test.describe('页面缓存', () => {
  test('后退回到缓存的工作台时，未再编辑也会获知另一页已修改此项目', async ({ page, context }) => {
    await page.goto('/')
    await expect(page.getByText('已保存到本机')).toBeVisible()
    const url = page.url()
    const start = await page.evaluate(() => performance.timeOrigin)
    await page.goto('/THIRD-PARTY.txt')
    const other = await context.newPage()
    await other.goto(url)
    await (await prepare(other, 'mail')).click()
    await expect(other.getByText('已保存到本机')).toBeVisible()

    await page.goBack({ waitUntil: 'commit', timeout: 5000 })
    await expect(page).toHaveURL(url)
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
    await expect(page.getByRole('alert')).toContainText('已修改此项目')
    await expect(page.getByText('已保存到本机')).toHaveCount(0)
    await button(page, '加载最新版').click()
    await expect(button(page, '查看 mail')).toBeVisible()
  })
})

async function holdWrites(page: Page) {
  // 持续发起只读请求，让事务在真正提交之前保持活动。
  return page.evaluateHandle(() => {
    const put = IDBObjectStore.prototype.put
    let writes = 0
    let released = 0
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      request.addEventListener('success', () => {
        const index = ++writes
        const hold = () => { if (released < index) this.count().onsuccess = hold }
        hold()
      })
      return request
    }
    return {
      pending: () => writes - released,
      release: () => { released++ },
    }
  })
}

test('较早的写入完成时，排队中的标记仍显示保存中，提交后重开保留标记', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const held = await holdWrites(page)
  await (await prepare(page, 'home')).click()
  await button(page, '标记 home').click()
  await held.evaluate(control => control.release())
  await page.waitForFunction(control => control.pending() === 1, held)
  await expect(page.getByText('保存中…')).toBeVisible()
  await expect(page.getByText('已保存到本机')).toHaveCount(0)
  await held.evaluate(control => control.release())
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await expect(button(page, '标记 home')).toHaveAttribute('aria-pressed', 'true')
})

test('两套项目同时入库互不影响，每套可独立改动并重开', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/')
  await button(other, '新建项目').click()
  await other.getByRole('textbox', { name: '项目名称' }).fill('移动端')
  await button(other, '创建项目').click()
  const [home, mail] = await Promise.all([prepare(page, 'home'), prepare(other, 'mail')])
  await Promise.all([home.click(), mail.click()])
  for (const [tab, name] of [[page, 'home'], [other, 'mail']] as const) {
    await expect(tab.getByText('已保存到本机')).toBeVisible()
    await tab.reload()
    await expect(tab.getByText('1 枚图标')).toBeVisible()
    await expect(button(tab, '查看 ' + name)).toBeVisible()
  }
})

test('升级通知打断旧页写入并释放连接，旧页可带走排队中的改动', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/THIRD-PARTY.txt')
  await holdWrites(page)
  await (await prepare(page, 'home')).click()
  await button(page, '标记 home').click()
  await expect(page.getByText('保存中…')).toBeVisible()

  // 新页申请升级，拿到独占连接后主动回滚，以便原版本工作台重开核对。
  const upgrade = other.evaluate(() => {
    const request = indexedDB.open('iconkiln', 3)
    request.onupgradeneeded = () => request.transaction!.abort()
    return new Promise(resolve => { request.onerror = () => resolve(request.error?.name) })
  })
  await expect(page.getByRole('alert')).toContainText(/数据库升级.*备份/, { timeout: 10_000 })
  expect(await upgrade).toBe('AbortError')
  await expect(button(page, '导入 SVG')).toBeDisabled()
  const { path } = await backup(page)
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  expect(data.icons[data.project.order[0]]).toMatchObject({ name: 'home', markSetIds: ['default'] })
  await other.goto(page.url())
  await expect(other.getByText('0 枚图标')).toBeVisible()
})

async function nextVersion(page: Page, abortFirstUpgrade = false) {
  // 数据库已升到 v2。让新标签页请求模拟的下一版结构，保留 Edge 的实际升级事务。
  await page.addInitScript(interrupt => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (name, version) {
      if (name !== 'iconkiln' || version === undefined) return open.call(this, name, version)
      const request = open.call(this, name, 3)
      request.addEventListener('upgradeneeded', () => {
        request.result.createObjectStore('migration')
        if (interrupt && !sessionStorage.getItem('interrupted')) {
          sessionStorage.setItem('interrupted', '1')
          const upgrade = request.transaction!
          upgrade.objectStore('projects').clear().onsuccess = () => upgrade.abort()
        }
      })
      return request
    }
  }, abortFirstUpgrade)
}

test('数据库升级受旧连接阻塞，提示先备份再关闭旧页并可重试，保留原项目', async ({ page, context }) => {
  await page.goto('/')
  await (await prepare(page, 'home')).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  // 保留一个不配合 versionchange 的旧连接。
  const blocker = await page.evaluateHandle(() => new Promise<IDBDatabase>(resolve => {
    const request = indexedDB.open('iconkiln', 2)
    request.onsuccess = () => resolve(request.result)
  }))
  const next = await context.newPage()
  await nextVersion(next)
  await next.goto('/')
  await expect(next.getByRole('alert')).toContainText(/升级.*备份.*关闭旧/)
  await expect(button(next, '重试')).toBeEnabled()
  await blocker.dispose()
  await page.close()
  await button(next, '重试').click()
  await expect(next.getByRole('row', { name: /未命名项目/ })).toContainText('1 枚图标')
})

// 仅核对浏览器的结构版本与对象仓。项目内容从工作台重开和下载的文件核对。
async function schema(page: Page) {
  return page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('iconkiln')
    request.onsuccess = () => {
      const db = request.result
      resolve({ version: db.version, stores: [...db.objectStoreNames] })
      db.close()
    }
  }))
}

test('中止升级时回滚结构和数据，升级后中止恢复只回滚副本，旧备份不降级数据库', async ({ page, context }) => {
  await page.goto('/')
  await (await prepare(page, 'home')).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  const original = await backup(page, 'original.json')
  const next = await context.newPage()
  await nextVersion(next, true)
  await next.goto('/')
  await expect(next.getByRole('alert')).toContainText(/升级中断.*重试/)
  await expect(next.getByRole('table')).toHaveCount(0)
  expect(await schema(next)).toEqual({ version: 2, stores: ['projects'] })
  await page.reload()
  const unchanged = await backup(page, 'after-abort.json')
  expect(await readFile(unchanged.path)).toEqual(await readFile(original.path))

  await button(next, '重试').click()
  await expect(next.getByRole('table').getByRole('link')).toHaveText(['未命名项目'])
  const upgraded = { version: 3, stores: ['migration', 'projects'] }
  expect(await schema(next)).toEqual(upgraded)
  await next.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  })
  await next.getByLabel('选择项目备份').setInputFiles(original.path)
  await expect(next.getByRole('alert')).toContainText(/写入中断.*重试/)
  await next.reload()
  await expect(next.getByRole('table').getByRole('link')).toHaveText(['未命名项目'])
  expect(await schema(next)).toEqual(upgraded)
  await next.getByLabel('选择项目备份').setInputFiles(original.path)
  await expect(next.getByRole('row', { name: /恢复副本/ })).toContainText('1 枚图标')
  await next.reload()
  expect(await schema(next)).toEqual(upgraded)
  await next.getByRole('link', { name: /恢复副本/ }).click()
  await expect(button(next, '查看 home')).toBeVisible()
})

test('空闲期间数据库已升级，旧页首次提交就停止，取消离开后仍可备份', async ({ page, context }) => {
  await page.goto('/')
  const pending = await prepare(page, 'home')
  const next = await context.newPage()
  await nextVersion(next)
  await next.goto('/')
  await expect(next.getByRole('row', { name: /未命名项目/ })).toContainText('0 枚图标')

  await pending.click()
  await expect(page.getByRole('alert')).toContainText(/数据库升级.*备份/)
  const leaving = page.waitForEvent('dialog', { timeout: 3000 })
  await page.close({ runBeforeUnload: true })
  const dialog = await leaving
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  expect((await backup(page)).names).toEqual(['home'])
  await next.reload()
  await expect(next.getByRole('row', { name: /未命名项目/ })).toContainText('0 枚图标')
})

test('列表中确认的名称和标色遇到其他标签页先保存时，可先备份再刷新列表', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const list = await context.newPage()
  await list.goto('/')
  await button(list, '编辑项目').click()
  await list.getByRole('textbox', { name: '项目名称' }).fill('官网')
  await list.getByRole('radio', { name: '蓝色' }).check()
  await (await prepare(page, 'mail')).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await button(list, '保存更改').click()
  const dialog = list.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('已被修改')
  const download = list.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载项目备份' }).click()
  const path = test.info().outputPath('renamed.json')
  await (await download).saveAs(path)
  const data: BackupFile = JSON.parse(await readFile(path, 'utf8'))
  expect(data.project).toMatchObject({ name: '官网', color: 'blue', order: [] })
  await button(list, '刷新列表').click()
  await expect(list.getByRole('row', { name: /未命名项目/ })).toContainText('1 枚图标')
})
