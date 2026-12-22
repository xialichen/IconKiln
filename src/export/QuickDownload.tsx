import { useMemo } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { defaultExportSettings, type Icon } from '../projects/project'
import { useSvgDownload } from './useSvgDownload'
import { planSvg } from './svgFile'

export function QuickDownload({ selection }: { selection: Icon[] }) {
  const { entries, conflicts, caseConflicts } = useMemo(() => planSvg(selection, defaultExportSettings), [selection])
  const { start, failed, packing } = useSvgDownload(entries, 'quick')
  const label = packing ? '快速下载 · 正在打包 ' + packing + ' 枚…'
    : entries.length > 1 ? '快速下载 SVG ZIP' : '快速下载 SVG'

  return (
    <>
      <button className="lib-action" aria-label={label} title={label}
        disabled={packing > 0 || !entries.length || conflicts.length > 0} onClick={start}>
        {packing ? <LoaderCircle className="download-spinner" size={16} aria-hidden /> : <Download size={16} aria-hidden />}
      </button>
      {failed && <p className="export-warning" role="alert">快速下载失败，请重试。</p>}
      {conflicts.length > 0 && (
        <p className="export-warning" role="alert">快速下载文件名冲突，请改名后重试。{conflicts.join('。')}</p>
      )}
      {caseConflicts.length > 0 && (
        <p className="export-warning export-caution" role="alert">
          快速下载的文件在不区分大小写的设备上解压时可能重名。请先改名或分开下载。{caseConflicts.join('。')}
        </p>
      )}
    </>
  )
}
