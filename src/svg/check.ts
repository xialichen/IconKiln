import { limits } from './limits'

export type CheckedSvg = { svg: string } | { error: string }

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
    return { error: '图形为空白，请检查填充、透明度和画布范围。' }
  } catch {
    return { error: '无法绘制 SVG，请检查图形和画布尺寸。' }
  }
}

export async function checkSvg(input: File | string, signal?: AbortSignal): Promise<CheckedSvg> {
  const oversized = typeof input === 'string'
    ? input.length > limits.bytes || new TextEncoder().encode(input).length > limits.bytes
    : input.size > limits.bytes
  if (oversized) return { error: 'SVG 大小超过 1 MiB，请精简后重试。' }
  if (signal?.aborted) return { error: '已取消检查。' }
  return new Promise<CheckedSvg>(resolve => {
    const worker = new Worker(new URL('./check.worker.ts', import.meta.url), { type: 'module' })
    const finish = (result: CheckedSvg) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      worker.terminate()
      resolve(result)
    }
    const cancel = () => finish({ error: '已取消检查。' })
    const timer = setTimeout(() => finish({ error: '检查超时，请简化图形后重试。' }), limits.milliseconds)
    signal?.addEventListener('abort', cancel)
    worker.onmessage = event => finish(event.data)
    worker.onerror = () => finish({ error: '无法检查 SVG，请重试。' })
    worker.postMessage(input)
  }).then(verifyDrawing).catch(() => ({ error: '无法检查 SVG，请重试。' }))
}
