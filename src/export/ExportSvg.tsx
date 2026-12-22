import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, X } from 'lucide-react'
import { MarkSetPicker } from '../library/MarkSetPicker'
import { defaultExportSettings, isMarked, type ExportSettings, type Icon, type Project } from '../projects/project'
import { svgImage } from '../svg/check'
import { ExportFont } from './ExportFont'
import { downloadSvg } from './download'
import { planSvg } from './svgFile'
import './export.css'

const labels = { all: '全部', selected: '当前选中', marked: '已标记', unmarked: '未标记' }
const scopes = Object.keys(labels) as ExportSettings['scope'][]

export function useExportScope(project: Project, selected: Set<string>) {
  const settings = project.exportSettings ?? defaultExportSettings
  const { activeMarkSetId } = project
  const markedScope = settings.scope === 'marked' || settings.scope === 'unmarked'
  const markSet = project.markSets.find(set => set.id === activeMarkSetId)!
  const marks = useMemo(() => {
    const marked: Icon[] = []
    const unmarked: Icon[] = []
    for (const icon of project.icons) {
      if (isMarked(icon, activeMarkSetId)) marked.push(icon)
      else unmarked.push(icon)
    }
    return { marked, unmarked }
  }, [project.icons, activeMarkSetId])
  const selection = useMemo(() => project.icons.filter(icon => selected.has(icon.id)), [project.icons, selected])
  const ranges = { all: project.icons, selected: selection, ...marks }
  const icons = ranges[settings.scope]
  return {
    settings, markSet, ranges, icons,
    label: labels[settings.scope] + ' ' + icons.length,
    setName: markedScope ? markSet.name : undefined,
  }
}

export function ExportSvg({ project, scope, open, onClose, onEdit }: {
  project: Project
  scope: ReturnType<typeof useExportScope>
  open: boolean
  onClose: () => void
  onEdit?: (next: Project) => void
}) {
  const [packing, setPacking] = useState(0)
  const [failed, setFailed] = useState(false)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open) close.current?.focus() }, [open])
  const { settings, ranges, icons } = scope
  const { entries, conflicts, caseConflicts } = useMemo(() => planSvg(icons, settings), [icons, settings])

  function change(next: Partial<ExportSettings>) {
    onEdit?.({ ...project, exportSettings: { ...settings, ...next } })
  }

  async function start() {
    setFailed(false)
    setPacking(entries.length)
    try {
      await downloadSvg(entries, 'svg')
    } catch {
      setFailed(true)
    } finally {
      setPacking(0)
    }
  }

  // 收起只隐藏面板，保留正在准备或打包的字体工具。
  return (
    <section className="panel left-panel export-panel" id="export-panel" aria-label="导出设置" hidden={!open}
      onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="import-title">
        <h2>导出设置</h2>
        <button ref={close} aria-label="收起导出" onClick={onClose}><X size={18} aria-hidden /></button>
      </div>
      <h3>导出范围</h3>
      <div className="panel-scopes">
        {scopes.map(scope => (
          <label key={scope}>
            <input type="radio" name="scope" checked={scope === settings.scope} disabled={!onEdit}
              onChange={() => change({ scope })} />
            {labels[scope]} <span>{ranges[scope].length}</span>
          </label>
        ))}
      </div>
      {open && (
        <div className="panel-mark-set">
          标记集
          <MarkSetPicker project={project} onEdit={onEdit} />
        </div>
      )}
      <p>选区仅在本页有效，标记和导出设置随项目保存。</p>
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
      <div className="export-actions">
        <button className="lib-action primary" onClick={start}
          disabled={packing > 0 || entries.length === 0 || conflicts.length > 0}>
          <Download size={17} aria-hidden />{packing ? '正在打包 ' + packing + ' 枚…' : '导出 SVG ZIP'}
        </button>
        <ExportFont icons={entries} svgConflict={conflicts.length > 0} perIconClass={settings.perIconClass ?? false}
          onClassChange={onEdit && (perIconClass => change({ perIconClass }))} />
      </div>
      {open && (
        <>
          <h3>SVG 文件名</h3>
          <div className="panel-fields">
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
        </>
      )}
    </section>
  )
}
