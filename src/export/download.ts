import type { SvgEntry } from './svgFile'

export function downloadZip(bytes: Uint8Array<ArrayBuffer>) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  link.download = 'icons.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

export async function downloadSvg(entries: SvgEntry[], format: 'svg' | 'both') {
  const worker = new Worker(new URL('./svgZip.worker.ts', import.meta.url), { type: 'module' })
  try {
    const bytes = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      worker.onmessage = event => resolve(event.data)
      worker.onerror = worker.onmessageerror = reject
      worker.postMessage({ entries, format })
    })
    downloadZip(bytes)
  } finally {
    worker.terminate()
  }
}
