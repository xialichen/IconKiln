import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Browser } from '@playwright/test'

const dot = '<circle cx="10" cy="10" r="5"/>'
const svg = (content: string) => '<svg viewBox="0 0 20 20">' + content + '</svg>'
const command = 'L15 5L15 15L5 15L5 5'

export const limits: { budget: string; samples: number[]; reason: RegExp; source: (n: number) => string }[] = [
  {
    budget: 'bytes', samples: [524288, 1048576, 1048577], reason: /超过 1 MiB/,
    source: n => svg(dot).padEnd(n),
  },
  {
    budget: 'depth', samples: [16, 32, 33], reason: /嵌套过深/,
    source: n => svg('<g>'.repeat(n - 2) + dot + '</g>'.repeat(n - 2)),
  },
  {
    budget: 'elements', samples: [2048, 4096, 4097], reason: /元素过多/,
    source: n => svg('<g/>'.repeat(n - 2) + dot),
  },
  {
    // 根元素和独立圆各占一个节点，每次 use 加被引用的圆再占两个节点。
    budget: 'uses', samples: [1023, 2047, 2048], reason: /引用展开超限/,
    source: n => svg('<defs><circle id="tile" cx="10" cy="10" r="5"/></defs>' + dot +
      '<use href="#tile"/>'.repeat(n)),
  },
  {
    budget: 'path', samples: [65536, 131072, 131073], reason: /路径过长/,
    source: n => {
      const d = 'M5 5' + command.repeat(Math.floor((n - 5) / command.length))
      return svg('<path d="' + d.padEnd(n - 1) + 'Z"/>')
    },
  },
  {
    budget: 'side', samples: [2048, 4096, 4097], reason: /画布尺寸超限/,
    source: n => '<svg width="' + n + '" height="' + n + '" viewBox="0 0 20 20">' + dot + '</svg>',
  },
]

// 用独立进程采样，避免页面忙于处理图形时漏记峰值。仅统计本次隔离 Edge 的渲染进程。
export async function rendererMemory(browser: Browser) {
  const session = await browser.newBrowserCDPSession()
  const { processInfo } = await session.send('SystemInfo.getProcessInfo')
  await session.detach()
  const ids = processInfo.filter(p => p.type === 'renderer').map(p => p.id)
  if (!ids.length || !ids.every(Number.isSafeInteger)) throw Error('找不到本次 Edge 的渲染进程')
  const sampler = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
    $renderers = Get-Process -Id ${ids.join(',')}
    for ($i=0; $i -lt 12000; $i++) {
      $bytes = 0
      foreach ($p in $renderers) {
        if (!$p.HasExited) { $p.Refresh(); $bytes += $p.WorkingSet64 }
      }
      if (!$bytes) { break }
      [Console]::WriteLine($bytes)
      Start-Sleep -Milliseconds 25
    }
  `], { windowsHide: true })
  let latest = 0
  let before = 0
  let peak = 0
  const stream = createInterface({ input: sampler.stdout })
  await new Promise<void>((resolve, reject) => {
    sampler.on('error', reject)
    sampler.on('exit', () => reject(Error('无法获取 Edge 工作集')))
    stream.on('line', line => {
      latest = +line
      peak = Math.max(peak, latest)
      resolve()
    })
  })
  return {
    reset() { peak = before = latest },
    read() { return { before, peak } },
    stop() { sampler.kill() },
  }
}
