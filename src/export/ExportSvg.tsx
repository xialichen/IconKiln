import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import type { Icon } from '../projects/project'
import { planSvg, type SvgEntry } from './svgFile'
import './export.css'

async function pack(entries: SvgEntry[]) {
  const worker = new Worker(new URL('./svgZip.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      worker.onmessage = event => resolve(event.data)
      worker.onerror = worker.onmessageerror = reject
      worker.postMessage(entries)
    })
  } finally {
    worker.terminate()
  }
}

function download(bytes: Uint8Array<ArrayBuffer>) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  link.download = 'icons.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

export function ExportSvg({ icons }: { icons: Icon[] }) {
  const [packing, setPacking] = useState(0)
  const [failed, setFailed] = useState(false)
  const { entries, conflicts } = useMemo(() => planSvg(icons), [icons])

  async function start() {
    setFailed(false)
    setPacking(entries.length)
    try {
      download(await pack(entries))
    } catch {
      setFailed(true)
    } finally {
      setPacking(0)
    }
  }

  return (
    <>
      <button className="lib-action" onClick={start}
        disabled={packing > 0 || entries.length === 0 || conflicts.length > 0}>
        <Download size={17} aria-hidden />{packing ? '正在打包 ' + packing + ' 枚…' : '导出 SVG ZIP'}
      </button>
      {failed && <p className="export-warning" role="alert">SVG 打包失败，请重试。</p>}
      {conflicts.length > 0 && (
        <p className="export-warning" role="alert">
          文件名冲突，请改名后再导出。{conflicts.join('。')}
        </p>
      )}
    </>
  )
}
