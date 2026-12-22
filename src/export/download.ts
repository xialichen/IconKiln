import type { SvgZipFormat } from './archive'
import type { SvgEntry } from './svgFile'

export function downloadFile(file: string, blob: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = file
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

export function downloadZip(bytes: Uint8Array<ArrayBuffer>) {
  downloadFile('icons.zip', new Blob([bytes], { type: 'application/zip' }))
}

export async function downloadSvg(entries: SvgEntry[], format: SvgZipFormat) {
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
