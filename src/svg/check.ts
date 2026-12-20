import { limits } from './limits'

export type CheckedSvg = { symbol?: string } & ({ svg: string; note?: string; warning?: string } | { error: string })

export function svgImage(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

// 只绘制检查后重建的 SVG。
export async function drawSvg(svg: string, size: number) {
  const image = new Image()
  image.src = svgImage(svg)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, 0, 0, size, size)
  return ctx
}

// 检查透明度，白色图形在白色背景上也能入库。
async function verifyDrawing(result: CheckedSvg): Promise<CheckedSvg> {
  if ('error' in result) return result
  try {
    const ctx = await drawSvg(result.svg, 256)
    const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return result
    const error = result.warning ? '移除图片引用后只剩空白，请将图片转为矢量图形。' : '图形为空白，请检查填充、透明度和画布范围。'
    return { symbol: result.symbol, error }
  } catch {
    return { symbol: result.symbol, error: '无法绘制 SVG，请检查图形和画布尺寸。' }
  }
}

// 同批串行检查，复用解析环境。当前项出错或超时时只丢弃它的 Worker。
export async function checkSources(
  inputs: (File | string)[],
  signal?: AbortSignal,
  progress?: (done: number) => void,
) {
  let worker: Worker | undefined
  const results: CheckedSvg[][] = []
  function stop() {
    worker?.terminate()
    worker = undefined
  }

  async function check(input: File | string): Promise<CheckedSvg[]> {
    const oversized = typeof input === 'string'
      ? input.length > limits.bytes || new TextEncoder().encode(input).length > limits.bytes
      : input.size > limits.bytes
    if (oversized) return [{ error: 'SVG 大小超过 1 MiB，请精简后重试。' }]
    try {
      const result = await new Promise<CheckedSvg[]>(resolve => {
        worker ??= new Worker(new URL('./check.worker.ts', import.meta.url), { type: 'module' })
        const finish = (result: CheckedSvg[]) => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', cancel)
          resolve(result)
        }
        const fail = (error: string) => {
          stop()
          finish([{ error }])
        }
        const cancel = () => fail('已取消检查。')
        worker.onmessage = event => finish(event.data)
        worker.onerror = worker.onmessageerror = () => fail('无法检查 SVG，请重试。')
        worker.postMessage(input)
        const timer = setTimeout(() => fail('检查超时，请简化图形后重试。'), limits.milliseconds)
        signal?.addEventListener('abort', cancel)
      })
      const checked: CheckedSvg[] = []
      for (const item of result) {
        if (signal?.aborted) break
        checked.push(await verifyDrawing(item))
      }
      return checked
    } catch {
      stop()
      return [{ error: '无法检查 SVG，请重试。' }]
    }
  }

  try {
    for (const input of inputs) {
      if (signal?.aborted) break
      results.push(await check(input))
      progress?.(results.length)
    }
    return results
  } finally {
    stop()
  }
}

export async function checkSvgs(inputs: (File | string)[], signal?: AbortSignal, progress?: (done: number) => void) {
  const groups = await checkSources(inputs, signal, progress)
  // 单枚检查入口不提供损失确认，不能把未确认的版本交给恢复或模型。
  return groups.map((group): CheckedSvg => {
    if (group.length !== 1) return { error: '请提供单枚图标的 SVG。' }
    const item = group[0]
    if ('svg' in item && item.warning) return { error: '含图片引用，请提供完整独立的矢量图形。' }
    return item
  })
}

export async function checkSvg(input: File | string, signal?: AbortSignal): Promise<CheckedSvg> {
  const [result] = await checkSvgs([input], signal)
  return result ?? { error: '已取消检查。' }
}
