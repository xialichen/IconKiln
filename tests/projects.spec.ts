import { expect, test, type Page } from '@playwright/test'

async function openList(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('已保存')
  await page.getByRole('link', { name: '项目列表' }).click()
  await expect(page.getByText(/清除站点数据/)).toBeVisible()
}

async function createFromList(page: Page, name: string) {
  await page.getByRole('button', { name: '新建项目' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '项目名称' }).fill(name)
  await dialog.getByRole('button', { name: '创建项目' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('已保存')
}

async function editProject(page: Page, current: string, name: string, color: string) {
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: current, exact: true }) })
  await row.getByRole('button', { name: '编辑项目' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: '项目名称' }).fill(name)
  await dialog.getByRole('radio', { name: color }).check()
  await dialog.getByRole('button', { name: '保存更改' }).click()
  await expect(dialog).toBeHidden()
}

test('在列表新建项目，刷新后留在新项目，仍可打开原项目', async ({ page }) => {
  await openList(page)
  await createFromList(page, '移动端')
  const url = page.url()
  await page.reload()
  await expect(page.getByRole('heading', { name: '移动端' })).toBeVisible()
  await expect(page.getByText('0 枚图标')).toBeVisible()
  await page.getByRole('link', { name: '项目列表' }).click()
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['移动端', '未命名项目'])
  await page.getByRole('link', { name: '未命名项目' }).click()
  await expect(page).not.toHaveURL(url)
  await expect(page.getByRole('heading', { name: '未命名项目' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('已保存')
})

test('两套项目分别改名和标色，切换与刷新后各自保留', async ({ page }) => {
  await openList(page)
  await createFromList(page, '应用')
  await page.getByRole('link', { name: '项目列表' }).click()
  await editProject(page, '应用', '移动端', '蓝色')
  await editProject(page, '未命名项目', '官网', '绿色')
  await page.reload()
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['官网', '移动端'])
  for (const [name, color] of [['官网', '绿色'], ['移动端', '蓝色']]) {
    const row = page.getByRole('row', { name: new RegExp(name) })
    await expect(row.getByRole('img', { name: color })).toBeVisible()
    await expect(row.getByRole('time')).toHaveText(/\d{4}.*\d{2}:\d{2}/)
    await row.getByRole('link').click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.getByRole('img', { name: color })).toBeVisible()
    await expect(page.getByRole('status')).toContainText('已保存')
    await page.getByRole('link', { name: '项目列表' }).click()
  }
})

test('默认最近修改优先，可切换名称、创建时间、颜色和反向排序', async ({ page }) => {
  await openList(page)
  for (const name of ['第二套', '第三套']) {
    await createFromList(page, name)
    await page.getByRole('link', { name: '项目列表' }).click()
  }
  await editProject(page, '第三套', 'Beta', '绿色')
  await editProject(page, '未命名项目', 'Gamma', '蓝色')
  await editProject(page, '第二套', 'Alpha', '紫色')
  const names = page.getByRole('table').getByRole('link')
  const sort = page.getByRole('combobox', { name: '排序' })
  await expect(names).toHaveText(['Alpha', 'Gamma', 'Beta'])
  await sort.selectOption({ label: '项目名称' })
  await expect(names).toHaveText(['Alpha', 'Beta', 'Gamma'])
  await sort.selectOption({ label: '创建时间' })
  await expect(names).toHaveText(['Beta', 'Alpha', 'Gamma'])
  await sort.selectOption({ label: '项目颜色' })
  await expect(names).toHaveText(['Beta', 'Gamma', 'Alpha'])
  await page.getByRole('button', { name: '反向排序' }).click()
  await expect(names).toHaveText(['Alpha', 'Gamma', 'Beta'])
  await sort.selectOption({ label: '最后修改' })
  await page.getByRole('button', { name: '反向排序' }).click()
  await expect(names).toHaveText(['Beta', 'Gamma', 'Alpha'])
})

test('删除前说明本机无回收站，取消不变，确认后仅删除目标，旧地址也不能恢复项目', async ({ page }) => {
  await openList(page)
  await createFromList(page, '旧官网')
  const url = page.url()
  await page.getByRole('link', { name: '项目列表' }).click()
  const remove = page.getByRole('row', { name: /旧官网/ }).getByRole('button', { name: '删除项目' })
  const dialog = page.getByRole('dialog')
  await remove.click()
  await expect(dialog).toContainText('旧官网')
  await expect(dialog).toContainText('本机没有回收站')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.reload()
  const names = page.getByRole('table').getByRole('link')
  await expect(names).toHaveText(['旧官网', '未命名项目'])

  await remove.click()
  await dialog.getByRole('button', { name: '确认删除' }).click()
  await expect(names).toHaveText(['未命名项目'])
  await page.goto(url)
  await expect(names).toHaveText(['未命名项目'])
  await page.goto('/')
  await expect(names).toHaveText(['未命名项目'])
})

test('删除最后一个项目后，重开首页保留空列表，仍可主动新建', async ({ page }) => {
  await openList(page)
  await page.getByRole('button', { name: '删除项目' }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '项目列表' })).toBeVisible()
  await expect(page.getByText('还没有项目')).toBeVisible()
  await createFromList(page, '新官网')
})

test('确认删除期间另一页改名，旧列表不能删除新版，刷新列表后能看到新名字', async ({ page, context }) => {
  await openList(page)
  await page.getByRole('button', { name: '删除项目' }).click()
  const other = await context.newPage()
  await other.goto('/')
  await editProject(other, '未命名项目', '官网', '蓝色')
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByRole('alert')).toContainText('项目已被修改或删除')
  await page.getByRole('button', { name: '刷新列表' }).click()
  await expect(page.getByRole('link', { name: '官网' })).toBeVisible()
  await expect(page.getByRole('img', { name: '蓝色' })).toBeVisible()
})
