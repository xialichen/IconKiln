import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Check, Copy, LayoutGrid, ListChecks, Pencil, Replace, Sparkles, Trash2, Upload, X } from 'lucide-react'
import { ExportSvg } from '../export/ExportSvg'
import { updateIcon, type Icon, type Project } from '../projects/project'
import { svgImage } from '../svg/check'
import { applyImport, type ImportItem } from './addIcon'
import { IconGrid, SelectionToolbar } from './IconGrid'
import { HistoryControls } from './HistoryControls'
import { ImportDialog, ImportReport } from './ImportDialog'
import { LibrarySearch, searchIcons } from './LibrarySearch'
import { SourceEditor, type SourceSession } from './SourceEditor'
import { useFileDrop } from './useFileDrop'
import './library.css'

function codepoint(icon: Icon) {
  return 'U+' + icon.codepoint.toString(16).toUpperCase()
}

function DeleteIconDialog({ icon, onCancel, onConfirm }: {
  icon: Icon
  onCancel: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="delete-icon" aria-labelledby="delete-title" onCancel={onCancel}>
      <h2 id="delete-title">删除「{icon.name}」？</h2>
      <p>名称可以再次使用。字体码位 <code>{codepoint(icon)}</code> 将永久停用。</p>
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
  generation: ReactNode
  comparing: boolean
  onModify: (icon: Icon) => void
}

export function Library({ project, sourceSession, onEdit, selected, setSelected, generation, comparing, onModify }: LibraryProps) {
  const [sourceTarget, setSourceTarget] = useState<Icon>()
  const [dialog, setDialog] = useState<'import' | 'replace' | 'delete' | File[]>()
  const drop = useFileDrop(files => { if (onEdit && !dialog && !sourceTarget) setDialog(files) })
  const [report, setReport] = useState<ImportItem[]>()
  const firstClick = useRef<HTMLButtonElement | null>(null)
  const currentButton = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState<string>()
  const [query, setQuery] = useState('')
  const [dragStartSelection, setDragStartSelection] = useState<Set<string>>()
  const matches = searchIcons(project, query, dragStartSelection ?? selected)
  const selection = project.icons.filter(icon => selected.has(icon.id))
  const current = selection.length === 1 ? selection[0] : undefined
  const importButton = (
    <button className="lib-action primary" title="导入 SVG 或随包 JSON" disabled={!onEdit} onClick={() => setDialog('import')}>
      <Upload size={17} aria-hidden />导入 SVG
    </button>
  )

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
    setReport(plan.length > 1 ? plan : undefined)
    onEdit?.(next)
    setDialog(undefined)
  }

  function mark(target: Icon) {
    const id = project.activeMarkSetId
    const markSetIds = target.markSetIds.includes(id)
      ? target.markSetIds.filter(set => set !== id) : [...target.markSetIds, id]
    onEdit?.(updateIcon(project, target, { markSetIds }).project)
  }

  function update(change: Pick<Icon, 'name'> | Pick<Icon, 'svg'>) {
    if (!current) return
    onEdit?.(updateIcon(project, current, change).project)
    setDialog(undefined)
  }

  function remove() {
    onEdit?.({ ...project, icons: project.icons.filter(icon => icon !== current) })
    setSelected(new Set())
    setDialog(undefined)
  }

  return (
    <section {...drop} onClickCapture={openSource} className="library" data-comparing={comparing || undefined} aria-label="图标库">
      <div className="library-tools">
        <LayoutGrid size={20} aria-hidden="true" />
        <h2>图标库</h2>
        <span className="count">{project.icons.length} 枚图标</span>
        <HistoryControls project={project} onEdit={onEdit} />
        {project.icons.length > 0 && importButton}
        {generation}
        <LibrarySearch query={query} onChange={setQuery} />
        <ExportSvg project={project} selected={selected} onEdit={onEdit} />
      </div>
      {report && <ImportReport plan={report} onDismiss={() => setReport(undefined)} />}
      {project.icons.length === 0 ? (
        <div className="empty">
          <img src="/empty.svg" alt="" width={320} height={190} />
          <h3>图标库还是空的</h3>
          <p>请先导入 SVG 或随包 JSON，确认入库后再导出整套图标。下载项目备份可保留图标和字体码位。</p>
          {importButton}
        </div>
      ) : (
        <>
          <SelectionToolbar matches={matches} selection={selection} onShowSelection={() => setQuery(':selected')}>
            {query.trim() && (
              <button className="lib-action" disabled={!matches.length}
                onClick={() => setSelected(new Set(matches.map(icon => icon.id)))}>
                <ListChecks size={15} aria-hidden />选中搜索结果
              </button>
            )}
            {selection.length > 0 && (
              <button className="lib-action" onClick={() => setSelected(new Set())}>
                <X size={14} aria-hidden />清空选区
              </button>
            )}
          </SelectionToolbar>
          <div className="icon-workspace">
            <IconGrid icons={matches} selected={selected} onSelect={setSelected}
              onDragChange={dragging => setDragStartSelection(dragging ? selected : undefined)}
              activeMarkSetId={project.activeMarkSetId} onMark={onEdit && mark}
              comparing={comparing} currentButton={currentButton} onRename={onEdit && (icon => setRenaming(icon.id))} />
            {current && (
              <section className="icon-details" aria-label="图标详情">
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
                </div>
                <div className="icon-actions">
                  <CopySvg key={current.id} svg={current.svg} />
                  <button className="lib-action generation" title="从这枚图标开始一组新候选" disabled={!onEdit} onClick={() => onModify(current)}>
                    <Sparkles size={16} aria-hidden />AI 修改
                  </button>
                  <button className="lib-action" disabled={!onEdit} onClick={() => setDialog('replace')}>
                    <Replace size={16} aria-hidden />替换图形
                  </button>
                  <button className="lib-action remove-icon" aria-label="删除图标" title="删除图标"
                    disabled={!onEdit} onClick={() => setDialog('delete')}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </section>
            )}
          </div>
        </>
      )}
      {sourceTarget && (
        <SourceEditor original={sourceTarget} session={sourceSession}
          current={project.icons.find(icon => icon.id === sourceTarget.id)} onClose={() => setSourceTarget(undefined)} />
      )}
      {(dialog === 'import' || Array.isArray(dialog)) && (
        <ImportDialog icons={project.icons} initialFiles={Array.isArray(dialog) ? dialog : undefined}
          onCancel={() => setDialog(undefined)} onAdopt={adopt} />
      )}
      {dialog === 'replace' && current && (
        <ImportDialog icons={project.icons} target={current} onCancel={() => setDialog(undefined)}
          onAdopt={([item]) => { if ('svg' in item) update({ svg: item.svg }) }} />
      )}
      {dialog === 'delete' && current && (
        <DeleteIconDialog icon={current} onCancel={() => setDialog(undefined)} onConfirm={remove} />
      )}
    </section>
  )
}
