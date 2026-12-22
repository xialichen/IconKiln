import { createServer } from 'node:http'
import { test as base, type Page } from '@playwright/test'
import { listenForModelRequests } from './model-service'

export const key = 'placeholder-for-generation-test'

export function deliver(...candidates: { name: string; svg: string }[]) {
  return { content: JSON.stringify({ candidates }) }
}

export interface Service {
  address: string
  cancelled: number
  preflights: (string | undefined)[]
  requests: { url?: string; authenticated: boolean; body: string }[]
  replies: (object | 'no-cors')[]
}

export const test = base.extend<{ service: Service }>({
  service: async ({}, use) => {
    const requests: Service['requests'] = []
    const preflights: Service['preflights'] = []
    const replies: Service['replies'] = []
    let cancelled = 0
    const server = createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      if (req.method === 'OPTIONS') {
        preflights.push(req.url)
        return res.writeHead(req.url?.includes('/preflight/') ? 403 : 204).end()
      }
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push({ url: req.url, authenticated: req.headers.authorization === 'Bearer ' + key, body })
      res.on('close', () => { if (!res.writableEnded) cancelled++ })
      if (req.url?.includes('/redirect/')) return res.writeHead(307, { Location: '/other' }).end()
      const reply = replies.shift()
      if (!reply) return res.writeHead(401).end()
      if (reply === 'no-cors') {
        res.removeHeader('Access-Control-Allow-Origin')
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...await reply } }] }))
    })
    const address = await listenForModelRequests(server)
    try {
      await use({ address, requests, replies, preflights, get cancelled() { return cancelled } })
    } finally {
      server.close()
      server.closeAllConnections()
    }
  },
})

export async function configureModel(page: Page, service: Service) {
  if (page.url() === 'about:blank') await page.goto('/')
  const panel = page.getByRole('region', { name: '候选区' })
  const wasOpen = await panel.isVisible()
  if (!wasOpen) await page.getByRole('button', { name: '生成图标' }).click()
  await panel.getByRole('button', { name: '连接模型' }).click()
  const dialog = page.getByRole('dialog', { name: '模型连接' })
  await dialog.getByLabel('服务地址').fill(service.address)
  await dialog.getByLabel('模型名').fill('fixture-model')
  await dialog.getByLabel('API Key').fill(key)
  await dialog.getByRole('button', { name: '关闭' }).click()
  if (!wasOpen) await panel.getByRole('button', { name: '收起候选' }).click()
}

export function tool(id: string, name: string, args: object) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
}

export function calls(...tool_calls: ReturnType<typeof tool>[]) {
  return { content: null, tool_calls }
}

export function delayedReply() {
  let finish!: (value: object) => void
  const reply = new Promise<object>(resolve => { finish = resolve })
  return { reply, finish }
}
