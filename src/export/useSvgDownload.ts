import { useState } from 'react'
import { downloadFile, downloadSvg } from './download'
import type { SvgEntry } from './svgFile'

export function useSvgDownload(entries: SvgEntry[], format: 'svg' | 'quick') {
  const [failed, setFailed] = useState(false)
  const [packing, setPacking] = useState(0)

  async function start() {
    setFailed(false)
    try {
      if (format === 'quick' && entries.length === 1) {
        const [entry] = entries
        downloadFile(entry.file, new Blob([entry.svg], { type: 'image/svg+xml' }))
      } else {
        setPacking(entries.length)
        await downloadSvg(entries, format)
      }
    } catch {
      setFailed(true)
    } finally {
      setPacking(0)
    }
  }

  return { start, failed, packing }
}
