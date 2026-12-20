import { defineConfig } from '@playwright/test'

// 仅显式指定此配置时访问正式静态站点。所有模型地址都由用例指向本机可控服务。
export default defineConfig({
  testDir: './tests',
  testMatch: [
    '**/generate.spec.ts', '**/modify.spec.ts', '**/library-access.spec.ts',
    '**/model-connection.spec.ts', '**/model-acceptance.spec.ts', '**/loopback.public.ts',
  ],
  use: {
    channel: 'msedge', locale: 'zh-CN',
    baseURL: 'https://iconkiln.zcy946.workers.dev/',
    permissions: ['local-network-access'],
  },
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 12_000 },
})
