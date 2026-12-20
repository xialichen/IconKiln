import { useMemo, useState } from 'react'
import { ChevronDown, Download, SlidersHorizontal } from 'lucide-react'
import { defaultExportSettings, type ExportSettings, type Project } from '../projects/project'
import { svgImage } from '../svg/check'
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

const labels = { all: '全部', selected: '当前选中', marked: '已标记', unmarked: '未标记' }
const scopes = Object.keys(labels) as ExportSettings['scope'][]

export function ExportSvg({ project, selected, onEdit }: {
  project: Project
  selected: Set<string>
  onEdit?: (next: Project) => void
}) {
  const [open, setOpen] = useState(false)
  const [packing, setPacking] = useState(0)
  const [failed, setFailed] = useState(false)
  const settings = project.exportSettings ?? defaultExportSettings
  const ranges = useMemo(() => ({
    all: project.icons,
    selected: project.icons.filter(icon => selected.has(icon.id)),
    marked: project.icons.filter(icon => icon.marked),
    unmarked: project.icons.filter(icon => !icon.marked),
  }), [project.icons, selected])
  const icons = ranges[settings.scope]
  const { entries, conflicts, caseConflicts } = useMemo(() => planSvg(icons, settings), [icons, settings])

  function change(next: Partial<ExportSettings>) {
    onEdit?.({ ...project, exportSettings: { ...settings, ...next } })
  }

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
      <div className="export-actions">
        {project.icons.length > 0 && (
          <button className="lib-action export-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
            <SlidersHorizontal size={16} aria-hidden />导出设置
            <span>{labels[settings.scope]} {icons.length}</span>
            <ChevronDown size={15} aria-hidden />
          </button>
        )}
        <button className="lib-action" onClick={start}
          disabled={packing > 0 || entries.length === 0 || conflicts.length > 0}>
          <Download size={17} aria-hidden />{packing ? '正在打包 ' + packing + ' 枚…' : '导出 SVG ZIP'}
        </button>
      </div>
      {open && project.icons.length > 0 && (
        <section className="export-panel" aria-label="导出设置">
          <div>
            <h3>导出范围</h3>
            <div className="export-scopes">
              {scopes.map(scope => (
                <label key={scope}>
                  <input type="radio" name="scope" checked={scope === settings.scope} disabled={!onEdit}
                    onChange={() => change({ scope })} />
                  {labels[scope]} <span>{ranges[scope].length}</span>
                </label>
              ))}
            </div>
            <p>勾选仅在本页有效，标记和导出设置随项目保存。</p>
            <h3>SVG 文件名</h3>
            <div className="export-names">
              <label>文件名前缀
                <input placeholder="例如 ui-" value={settings.prefix} disabled={!onEdit}
                  onChange={event => change({ prefix: event.target.value })} />
              </label>
              <label>文件名后缀
                <input placeholder="例如 -24" value={settings.suffix} disabled={!onEdit}
                  onChange={event => change({ suffix: event.target.value })} />
              </label>
            </div>
            <label className="export-codepoint">
              <input type="checkbox" checked={settings.codepointSuffix} disabled={!onEdit}
                onChange={event => change({ codepointSuffix: event.target.checked })} />
              追加码位后缀 <code>-U0xF001</code>
            </label>
          </div>
          <div className="export-preview">
            <h3>文件名预览 <span>{entries.length} 枚</span></h3>
            <ul aria-label="文件名预览">
              {entries.map(entry => (
                <li key={entry.codepoint}>
                  <img src={svgImage(entry.svg)} loading="lazy" width={24} height={24} alt="" />
                  <span title={entry.name}>{entry.file}</span>
                  <code>U+{entry.codepoint.toString(16).toUpperCase()}</code>
                </li>
              ))}
            </ul>
            <p>随包 JSON 仅包含本次交付的图标。</p>
          </div>
        </section>
      )}
      {!icons.length && project.icons.length > 0 && (
        <p className="export-warning">当前范围没有图标，请调整导出范围。</p>
      )}
      {failed && <p className="export-warning" role="alert">SVG 打包失败，请重试。</p>}
      {conflicts.length > 0 && (
        <p className="export-warning" role="alert">
          文件名冲突，请改名或在导出设置中追加码位后缀。{conflicts.join('。')}
        </p>
      )}
      {caseConflicts.length > 0 && (
        <p className="export-warning export-caution" role="alert">
          在不区分大小写的设备上解压时可能重名。建议在导出设置中追加码位后缀。{caseConflicts.join('。')}
        </p>
      )}
    </>
  )
}
