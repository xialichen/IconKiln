import { defineConfig } from '@playwright/test'

const port = Number(process.env.ICONKILN_PORT ?? 4180)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests',
  use: { baseURL, channel: 'msedge', locale: 'zh-CN' },
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    timeout: 120_000,
  },
})
