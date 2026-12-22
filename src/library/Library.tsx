import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Check, Copy, Download, Eye, Flag, Layers, ListChecks, Pencil, Replace, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { ExportSvg, useExportScope } from '../export/ExportSvg'
import { QuickDownload } from '../export/QuickDownload'
import { changeIcon, updateIcon, type Icon, type Project } from '../projects/project'
import { svgImage } from '../svg/check'
import { applyImport, type ImportItem, type ImportReportItem } from './addIcon'
import { BatchPanel } from './BatchPanel'
import { IconGrid, SelectionToolbar } from './IconGrid'
import { GridView, type Density } from './GridView'
import { HistoryControls, HistoryPanel } from './HistoryControls'
import { ImportDialog, ImportReport } from './ImportDialog'
import { LibrarySearch, useLibrarySearch } from './LibrarySearch'
import { MarkSetPicker } from './MarkSetPicker'
import { SourceEditor, type SourceSession } from './SourceEditor'
import { useFileDrop } from './useFileDrop'
import './library.css'

function codepoint(icon: Icon) {
  return 'U+' + icon.codepoint.toString(16).toUpperCase()
}

function DeleteIconsDialog({ selection, outsideResults, onCancel, onConfirm }: {
  selection: Icon[]
  outsideResults: Set<string>
  onCancel: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="delete-icon" aria-labelledby="delete-title" aria-describedby="delete-warning" onCancel={onCancel}>
      <h2 id="delete-title">删除 {selection.length} 枚图标？</h2>
      <p id="delete-warning">{outsideResults.size === selection.length && selection.length > 1
        ? selection.length + ' 枚均不在当前搜索结果中。'
        : '其中 ' + outsideResults.size + ' 枚不在当前搜索结果中。'}</p>
      <details>
        <summary>查看删除明细</summary>
        <ul>
          {selection.map(icon => (
            <li key={icon.id}>
              <img src={svgImage(icon.svg)} width={24} height={24} alt="" loading="lazy" />
              <span>{icon.name}</span>
              {outsideResults.has(icon.id) && <small>搜索结果外</small>}
              <code>{codepoint(icon)}</code>
            </li>
          ))}
        </ul>
      </details>
      <p>删除后可以整批撤销。名称可以复用，码位仍归原图标。</p>
      <div className="import-actions">
        <button className="lib-action" onClick={onCancel}>取消</button>
        <button className="lib-action danger" onClick={onConfirm}>确认删除</button>
      </div>
    </dialog>
  )
}

function RenameIcon({ name, icons, onRename, onClose }: {
  name: string
  icons: Icon[]
  onRename: (value: string) => void
  onClose: (returnFocus?: boolean) => void
}) {
  const [draft, setDraft] = useState(name)
  const next = draft.trim()
  const conflict = next !== name && icons.some(icon => icon.name === next)
  const error = !next ? '请输入图标名称。' : conflict ? '图标名称已存在，请换一个名称。' : ''
  return (
    <form onSubmit={event => {
      event.preventDefault()
      if (error) return
      if (next !== name) onRename(next)
      onClose(true)
    }} onBlur={event => {
      if (error || !event.currentTarget.contains(event.relatedTarget)) onClose()
    }} onKeyDown={event => { if (event.key === 'Escape') onClose(true) }}>
      <div className="icon-name">
        <input aria-label="图标名称" value={draft} autoFocus onFocus={event => event.target.select()}
          aria-invalid={!!error} aria-describedby={error ? 'rename-error' : undefined}
          onChange={event => setDraft(event.target.value)} />
        <button type="submit" aria-label="确认改名" title="确认改名" disabled={!!error}>
          <Check size={17} aria-hidden />
        </button>
        <button type="button" aria-label="取消改名" title="取消改名" onClick={() => onClose(true)}>
          <X size={17} aria-hidden />
        </button>
      </div>
      {error && <p id="rename-error" role="alert">{error}</p>}
    </form>
  )
}

function CopySvg({ svg }: { svg: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  useEffect(() => {
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    try {
      await navigator.clipboard.writeText(svg)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return (
    <div className="copy-svg" aria-live="polite">
      {status === 'manual' && (
        <label>无法写入剪贴板，请手动复制
          <textarea readOnly value={svg} aria-label="库内 SVG" onFocus={event => event.target.select()} />
        </label>
      )}
      <button className="lib-action" onClick={copy}>
        {status === 'copied' ? <><Check size={16} aria-hidden />已复制</> : <><Copy size={16} aria-hidden />复制 SVG</>}
      </button>
    </div>
  )
}

interface LibraryProps {
  sourceSession: SourceSession
  project: Project
  onEdit?: (next: Project) => void
  selected: Set<string>
  setSelected: (ids: Set<string>) => void
  children: (locate: (id: string) => void) => ReactNode
  generation: ReactNode
  comparing: boolean
  onModify: (icon: Icon) => void
}

export function Library({ project, sourceSession, onEdit, selected, setSelected, generation, comparing, onModify, children }: LibraryProps) {
  const [sourceTarget, setSourceTarget] = useState<Icon>()
  const firstClick = useRef<HTMLButtonElement | null>(null)
  const [density, setDensity] = useState<Density>('normal')
  const [dialog, setDialog] = useState<'replace' | 'delete'>()
  const [left, setLeft] = useState<'import' | 'batch' | 'export' | File[]>()
  const importing = left === 'import' || Array.isArray(left)
  const importButton = useRef<HTMLButtonElement>(null)
  const batchButton = useRef<HTMLButtonElement>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  const scope = useExportScope(project, selected)
  const drop = useFileDrop(files => { if (onEdit && !dialog && !sourceTarget) setLeft(files) })
  const [report, setReport] = useState<ImportReportItem[]>()
  const [right, setRight] = useState<'history' | 'preview'>()
  const historyButton = useRef<HTMLButtonElement>(null)
  const currentButton = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState<string>()
  const search = useLibrarySearch(project, selected)
  const { query, setQuery, matches, locate, back, renamed } = search
  const selection = scope.ranges.selected
  const markedCount = selection.filter(icon => icon.markSetIds.includes(project.activeMarkSetId)).length
  const allMarked = selection.length > 0 && selection.length === markedCount
  const panelHasPicker = left === 'batch' || left === 'export'
  const markAction = allMarked ? '取消标记' : '加标记'
  const outsideResults = new Set(selection.map(icon => icon.id))
  for (const icon of matches) outsideResults.delete(icon.id)
  const current = selection.length === 1 ? selection[0] : undefined

  if (!current && right === 'preview') setRight(undefined)

  const selectMatches = query.trim() && (
    <button className="lib-action" aria-label="选中搜索结果" title="选中搜索结果" disabled={!matches.length}
      onClick={() => setSelected(new Set(matches.map(icon => icon.id)))}>
      <ListChecks size={15} aria-hidden /><span className="selection-label">选中搜索结果</span>
    </button>
  )

  function closeImport() {
    setLeft(undefined)
    importButton.current?.focus()
  }

  // 单击展开详情会使网格换行。第二击可能落在别的图标或操作上，仍按第一击的身份编辑。
  function openSource(event: MouseEvent<HTMLElement>) {
    const first = firstClick.current
    firstClick.current = event.detail === 1 ? (event.target as Element).closest('button') : null
    if (event.detail !== 2 || !first || first !== currentButton.current || !current || !onEdit) return
    event.stopPropagation()
    event.preventDefault()
    first.focus({ preventScroll: true })
    setSourceTarget(current)
  }

  function adopt(plan: ImportItem[]) {
    const next = applyImport(project, plan)
    if (!next) return '项目的字体码位已耗尽。可替换现有图形，或在新项目中入库。'
    setQuery('')
    setReport(next.report)
    onEdit?.(next.project)
    closeImport()
  }

  function mark(targets: Set<string>, add: boolean) {
    const id = project.activeMarkSetId
    const icons = project.icons.map(icon => {
      if (!targets.has(icon.id) || icon.markSetIds.includes(id) === add) return icon
      const markSetIds = add ? [...icon.markSetIds, id] : icon.markSetIds.filter(set => set !== id)
      return changeIcon(icon, { markSetIds })
    })
    onEdit?.({ ...project, icons })
  }

  function update(change: Pick<Icon, 'name'> | Pick<Icon, 'svg'>) {
    if (!current) return
    const next = updateIcon(project, current, change)
    if ('name' in change) search.showRename(next.updated, next.project)
    onEdit?.(next.project)
    setDialog(undefined)
  }

  function remove() {
    if (!onEdit || !selection.length) return
    onEdit({ ...project, icons: project.icons.filter(icon => !selected.has(icon.id)) })
    setSelected(new Set())
    setDialog(undefined)
  }

  return (
    <section {...drop} onClickCapture={openSource} className="library" data-density={density}
      data-comparing={comparing || undefined} aria-label="图标库">
      <div className="library-tools">
        <h2>图标库</h2>
        <span className="count">{project.icons.length} 枚图标</span>
        <button ref={importButton} className="lib-action primary" title="导入 SVG 或随包 JSON"
          aria-expanded={importing} aria-controls="import-panel" disabled={!onEdit}
          onClick={() => setLeft(importing ? undefined : 'import')}>
          <Upload size={17} aria-hidden />导入 SVG
        </button>
        {generation}
        <button ref={batchButton} className="lib-action" aria-expanded={left === 'batch'} aria-controls="batch-panel"
          onClick={() => setLeft(left === 'batch' ? undefined : 'batch')}>
          <Layers size={16} aria-hidden />批量操作
        </button>
        <button ref={exportButton} className="lib-action export-toggle" aria-expanded={left === 'export'}
          aria-controls="export-panel" onClick={() => setLeft(left === 'export' ? undefined : 'export')}>
          <Download size={16} aria-hidden />导出设置
          {scope.setName && <span className="export-set" title={scope.setName}>{scope.setName}</span>}
          <span>{scope.label}</span>
        </button>
        <LibrarySearch query={query} onChange={setQuery} />
        <HistoryControls ref={historyButton} project={project} onEdit={onEdit} open={right === 'history'}
          onToggle={() => setRight(right === 'history' ? undefined : 'history')} />
        <GridView value={density} onChange={setDensity} />
      </div>
      <div className="library-body">
        {importing && onEdit && (
          <ImportDialog icons={project.icons} initialFiles={Array.isArray(left) ? left : undefined}
            onCancel={closeImport} onAdopt={adopt} />
        )}
        {left === 'batch' && (
          <BatchPanel project={project} selection={selection} onSelect={setSelected} selectMatches={selectMatches}
            onEdit={onEdit} markedCount={markedCount} onMark={add => mark(selected, add)}
            onClose={() => { setLeft(undefined); batchButton.current?.focus() }} />
        )}
        <ExportSvg project={project} scope={scope} open={left === 'export'} onEdit={onEdit}
          onClose={() => { setLeft(undefined); exportButton.current?.focus() }} />
        <div className="library-center">
          {report && <ImportReport plan={report} icons={project.icons} onLocate={locate} onDismiss={() => setReport(undefined)} />}
          {back && (
            <button className="return-search" onClick={back.restore}>返回 {back.query} 的搜索结果</button>
          )}
          {project.icons.length === 0 ? (
            <div className="empty">
              <img src="/empty.svg" alt="" width={320} height={190} />
              <h3>图标库还是空的</h3>
              <p>请先导入 SVG 或随包 JSON，确认入库后再导出整套图标。下载项目备份可保留图标和字体码位。</p>
              <button className="lib-action" disabled={!onEdit} onClick={() => setLeft('import')}>
                <Upload size={17} aria-hidden />选择文件导入
              </button>
            </div>
          ) : (
            <>
              <SelectionToolbar matches={matches} selection={selection} onShowSelection={() => setQuery(':selected')}>
                {selectMatches}
                <div className="selection-marks">
                  <button className="lib-action" aria-label={markAction} title={markAction + ' · ' + scope.markSet.name}
                    disabled={!onEdit || !selection.length} onClick={() => mark(selected, !allMarked)}>
                    <Flag size={16} fill={allMarked ? 'currentColor' : 'none'} aria-hidden />
                    {panelHasPicker && <span className="selection-label">{markAction}</span>}
                  </button>
                  {!panelHasPicker && <MarkSetPicker compact project={project} onEdit={onEdit} />}
                </div>
                <QuickDownload selection={selection} />
                {selection.length > 0 && (
                  <button className="lib-action" aria-label="清空选区" title="清空选区" onClick={() => setSelected(new Set())}>
                    <X size={14} aria-hidden /><span className="selection-label">清空选区</span>
                  </button>
                )}
                <button className="lib-action remove-icon" aria-label="删除图标" title="删除图标"
                  disabled={!onEdit || !selection.length} onClick={outsideResults.size ? () => setDialog('delete') : remove}>
                  <Trash2 size={16} aria-hidden />
                </button>
              </SelectionToolbar>
              <div className="icon-workspace">
                <IconGrid icons={matches} selected={selected} onSelect={setSelected}
                  grid={search.grid} target={search.target} onDragChange={search.onDragChange}
                  activeMarkSetId={project.activeMarkSetId}
                  onMark={onEdit && (icon => mark(new Set([icon.id]), !icon.markSetIds.includes(project.activeMarkSetId)))}
                  comparing={comparing} currentButton={currentButton} onRename={onEdit && (icon => { setRight(undefined); setRenaming(icon.id) })} />
              </div>
            </>
          )}
        </div>
        {right === 'history' ? (
          <HistoryPanel project={project} onEdit={onEdit}
            onClose={() => { setRight(undefined); historyButton.current?.focus() }} />
        ) : current && (
          <section className="panel right-panel icon-details" aria-label={right ? '图标预览' : '图标详情'}
            onKeyDown={event => { if (event.key === 'Escape' && right) setRight(undefined) }}>
            <div className="import-title">
              <strong>{right ? '图标预览' : '图标详情'}</strong>
              <button aria-label={right ? '收起预览' : '图标预览'} aria-expanded={!!right}
                title={right ? '收起预览' : '图标预览'} onClick={() => setRight(right ? undefined : 'preview')}>
                {right ? <X size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </div>
            {right ? (
              <div className="icon-sizes">
                <img src={svgImage(current.svg)} alt={current.name} width={160} height={160} />
                <h3 title={current.name}>{current.name}</h3>
                {[16, 24, 32, 48, 64].map(size => (
                  <div key={size}><img src={svgImage(current.svg)} alt="" width={size} height={size} /><span>{size} px</span></div>
                ))}
              </div>
            ) : (
              <>
                <img src={svgImage(current.svg)} alt={current.name} width={72} height={72} />
                <div>
                  {renaming === current.id && onEdit ? (
                    <RenameIcon key={current.id} name={current.name} icons={project.icons}
                      onRename={name => update({ name })} onClose={returnFocus => {
                        setRenaming(undefined)
                        if (returnFocus) currentButton.current?.focus()
                      }} />
                  ) : (
                    <div className="icon-name">
                      <h3 title={current.name}>{current.name}</h3>
                      <button aria-label="改名" title="改名" disabled={!onEdit} onClick={() => setRenaming(current.id)}>
                        <Pencil size={15} aria-hidden />
                      </button>
                    </div>
                  )}
                  <span>字体码位 <code>{codepoint(current)}</code></span>
                  {renamed?.id === current.id && renamed.name === current.name && !matches.includes(current) && (
                    <p className="rename-notice" role="status">
                      已改名 · <button className="show-selection" onClick={() => locate(current.id)}>查看图标</button>
                    </p>
                  )}
                </div>
                <div className="icon-actions">
                  <CopySvg key={current.id} svg={current.svg} />
                  <button className="lib-action generation" title="从这枚图标开始一组新候选" disabled={!onEdit} onClick={() => onModify(current)}>
                    <Sparkles size={16} aria-hidden />AI 修改
                  </button>
                  <button className="lib-action" disabled={!onEdit} onClick={() => setDialog('replace')}>
                    <Replace size={16} aria-hidden />替换图形
                  </button>
                </div>
              </>
            )}
          </section>
        )}
        {children(locate)}
      </div>
      {sourceTarget && (
        <SourceEditor original={sourceTarget} session={sourceSession}
          current={project.icons.find(icon => icon.id === sourceTarget.id)}
          onAdded={id => setSelected(new Set([id]))} onClose={() => setSourceTarget(undefined)} />
      )}
      {dialog === 'replace' && current && (
        <ImportDialog icons={project.icons} target={current} onCancel={() => setDialog(undefined)}
          onAdopt={([item]) => { if ('svg' in item) update({ svg: item.svg }) }} />
      )}
      {dialog === 'delete' && selection.length > 0 && (
        <DeleteIconsDialog selection={selection} outsideResults={outsideResults}
          onCancel={() => setDialog(undefined)} onConfirm={remove} />
      )}
    </section>
  )
}
