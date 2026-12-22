import { expect, test, type Page } from '@playwright/test'

const home = '<svg viewBox="0 0 24 24"><path d="M2 10L12 2L22 10V22H2Z"/></svg>'

function details(page: Page) {
  return page.getByRole('region', { name: '图标详情' })
}

async function add(page: Page, name: string, svg = home) {
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('选择文件').setInputFiles({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.getByRole('button', { name: '查看 ' + name, exact: true }).click()
}

async function reopen(page: Page, project: string, icon: string) {
  await page.close()
  const next = await page.context().newPage()
  await next.goto('/')
  await next.getByRole('link', { name: project, exact: true }).click()
  await next.getByRole('button', { name: '查看 ' + icon, exact: true }).click()
  return next
}

test('改名后重开，图形和字体码位保留，另一项目的同名图标不受影响', async ({ page }) => {
  await page.goto('/')
  await add(page, 'home')
  await page.getByRole('link', { name: '项目列表' }).click()
  await page.getByRole('button', { name: '新建项目' }).click()
  await page.getByLabel('项目名称').fill('官网')
  await page.getByRole('button', { name: '创建项目' }).click()
  await add(page, 'home')
  const preview = await details(page).getByRole('img').getAttribute('src')
  await details(page).getByRole('button', { name: '改名' }).click({ timeout: 3000 })
  const field = details(page).getByLabel('图标名称')
  await field.fill('house')
  await field.press('Enter')
  await expect(details(page)).toContainText('house')
  await expect(page.getByText('已保存到本机')).toBeVisible()

  const site = await reopen(page, '官网', 'house')
  await expect(details(site)).toContainText('U+F001')
  await expect(details(site).getByRole('img')).toHaveAttribute('src', preview!)
  await expect(site.getByRole('button', { name: '查看 home' })).toHaveCount(0)
  const original = await reopen(site, '未命名项目', 'home')
  await expect(details(original)).toContainText('U+F001')
  await expect(original.getByText('1 枚图标')).toBeVisible()
})

test('名称区分大小写，手动改名冲突时就地提示，失焦恢复旧名', async ({ page }) => {
  await page.goto('/')
  await add(page, 'search')
  await add(page, 'Search')
  const current = details(page)
  await current.getByRole('button', { name: '改名' }).click()
  const field = current.getByLabel('图标名称')
  await expect(field).toHaveValue('Search')
  await field.fill('search')
  await expect(current.getByRole('alert')).toContainText('已存在')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(current.getByRole('button', { name: '确认改名' })).toBeDisabled()
  await field.press('Enter')
  await current.getByText('U+F002').click()
  await expect(current.getByRole('heading')).toHaveText('Search')
  await expect(current.getByRole('alert')).toBeHidden()
  const next = await reopen(page, '未命名项目', 'Search')
  await expect(details(next)).toContainText('U+F002')
  await next.getByRole('button', { name: '查看 search', exact: true }).click()
  await expect(details(next)).toContainText('U+F001')
})

test('替换失败或取消时保留原图，确认替换只改变图形', async ({ page }) => {
  await page.goto('/')
  await add(page, 'home')
  const preview = details(page).getByRole('img', { name: 'home' })
  const original = await preview.getAttribute('src')
  const replace = details(page).getByRole('button', { name: '替换图形' })
  await replace.click({ timeout: 3000 })
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: '确认替换' })
  await dialog.getByLabel('SVG 源码').fill('<svg viewBox="0 0 24 24"><g/></svg>')
  await expect(dialog.getByRole('alert')).toContainText('空白')
  await expect(confirm).toBeDisabled()
  const chimney = home.replace('</svg>', '<rect x="16" y="2" width="3" height="7"/></svg>')
  await dialog.getByLabel('SVG 源码').fill(chimney)
  await expect(confirm).toBeEnabled()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(preview).toHaveAttribute('src', original!)

  await replace.click()
  await dialog.getByLabel('选择文件').setInputFiles({
    name: 'chimney.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(chimney),
  })
  await expect(dialog).toContainText('home')
  await expect(dialog.getByRole('img', { name: '当前图形' })).toHaveAttribute('src', original!)
  const replacement = await dialog.getByRole('img', { name: '替换预览' }).getAttribute('src')
  expect(replacement).not.toBe(original)
  await confirm.click()
  await expect(preview).toHaveAttribute('src', replacement!)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  const next = await reopen(page, '未命名项目', 'home')
  await expect(next.getByText('1 枚图标')).toBeVisible()
  await expect(details(next)).toContainText('U+F001')
  await expect(details(next).getByRole('img')).toHaveAttribute('src', replacement!)
})

test('单枚被筛掉时删除可取消，确认后重开能复用名称且原码位永久停用', async ({ page }) => {
  await page.goto('/')
  await add(page, 'house')
  await page.getByRole('searchbox', { name: '搜索图标' }).fill('mail')
  const remove = page.getByRole('button', { name: '删除图标' })
  await remove.click({ timeout: 3000 })
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('1 枚不在当前搜索结果中')
  await dialog.getByText('查看删除明细').click({ timeout: 3000 })
  await expect(dialog).toContainText('house')
  await expect(dialog).toContainText('U+F001')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(details(page)).toContainText('house')
  await remove.click()
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await add(page, 'house', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>')
  const next = await reopen(page, '未命名项目', 'house')
  await expect(details(next)).toContainText('U+F002')
  await expect(next.getByText('1 枚图标')).toBeVisible()
  const preview = await details(next).getByRole('img').getAttribute('src')
  expect(decodeURIComponent(preview!)).toContain('<circle')
})

test('只剩一个私用码位时可入库，耗尽后提示并且不回填', async ({ page }) => {
  // 仅为首次建库提供接近耗尽的码位记录。重开和所有断言仍通过工作台进行。
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (value, ...args) {
      if (this.name === 'projects') {
        const codepoints: Record<number, string> = {}
        for (const [start, end] of [[0xe000, 0xf8ff], [0xf0000, 0xffffd], [0x100000, 0x10fffc]]) {
          for (let cp = start; cp <= end; cp++) codepoints[cp] = crypto.randomUUID()
        }
        value = { ...value, codepoints }
      }
      return add.call(this, value, ...args)
    }
  })
  await page.goto('/')
  await expect(page.getByText('已保存到本机')).toBeVisible()
  await page.reload()
  await add(page, 'home')
  await expect(details(page)).toContainText('U+10FFFD')
  await page.getByRole('button', { name: '导入 SVG' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('SVG 源码').fill(home)
  await dialog.getByRole('button', { name: '确认入库' }).click()
  await expect(dialog.getByRole('alert')).toContainText('字体码位已耗尽')
  await dialog.getByRole('button', { name: '取消' }).click()
  const next = await reopen(page, '未命名项目', 'home')
  await expect(next.getByText('1 枚图标')).toBeVisible()
  await expect(details(next)).toContainText('U+10FFFD')
})
