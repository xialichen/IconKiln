import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, FileUp, Image, X } from 'lucide-react'
import type { Icon } from '../projects/project'
import { svgImage } from '../svg/check'
import { checkImport, fileName, type ImportResult } from './importSources'
import { useFileDrop } from './useFileDrop'
import { planImport, type ImportItem, type ImportReportItem } from './addIcon'

interface ImportProps {
  icons: Icon[]
  droppedFiles?: File[]
  target?: Icon
  onCancel: () => void
  onAdopt: (plan: ImportItem[]) => string | void
}

function summary(plan: ImportItem[], pending = 0) {
  const skipped = plan.filter(item => 'error' in item).length
  const replaced = plan.filter(item => item.replaceIndex !== undefined).length
  return '新增 ' + (plan.length - skipped - replaced) + ' 枚，替换 ' + replaced + ' 枚，跳过 ' + (skipped - pending) + ' 项' +
    (pending ? '，待确认 ' + pending + ' 项（默认跳过）' : '')
}

function action(item: ImportItem) {
  return (item.replaceIndex === undefined ? '新增 ' : '替换 ') + item.name
}

function ImportRows({ plan, pending, review, locate }: {
  plan: ImportItem[]
  pending?: Map<number, ImportItem>
  review?: (index: number) => ReactNode
  locate?: (index: number) => ReactNode
}) {
  return (
    <ul className="import-rows" aria-label="导入明细">
      {plan.map((item, index) => {
        const preview = pending?.get(index) ?? item
        return (
          <li key={index}>
            {'svg' in preview ? <img loading="lazy" src={svgImage(preview.svg)} alt={preview.warning ? '处理后预览' : ''} width={36} height={36} /> :
              <Image size={22} aria-hidden />}
            <div>
              <span>{item.source}</span>
              {pending?.has(index) ? <strong className="replace">待确认</strong> :
                'error' in item ? <p>跳过 · {item.error}</p> :
                <strong className={item.replaceIndex !== undefined ? 'replace' : ''}>{action(item)}</strong>}
              {'svg' in preview && preview.note && <small>{preview.note}</small>}
              {review?.(index)}
            </div>
            {locate?.(index)}
          </li>
        )
      })}
    </ul>
  )
}

export function ImportReport({ plan, icons, onLocate, onDismiss }: {
  plan: ImportReportItem[]
  icons: Icon[]
  onLocate: (id: string) => void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(false)
  const names = open ? new Map(icons.map(icon => [icon.id, icon.name])) : undefined
  const rows = open ? plan.toSorted((a, b) => Number('error' in b) - Number('error' in a)) : []
  return (
    <div className="import-report">
      <div>
        <p aria-live="polite">上次导入 · {summary(plan)}</p>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '收起明细' : '查看导入明细'}
        </button>
        <button aria-label="关闭导入明细" onClick={onDismiss}><X size={16} aria-hidden /></button>
      </div>
      {open && <ImportRows plan={rows} locate={index => {
        const { iconId } = rows[index]
        if (!iconId) return
        const name = names?.get(iconId)
        if (!name) return <small>已不在图标库</small>
        return (
          <button aria-label={'查看图标 ' + name} title={'查看图标 ' + name} onClick={() => {
            setOpen(false)
            onLocate(iconId)
          }}>查看图标</button>
        )
      }} />}
    </div>
  )
}

export function ImportDialog({ icons, droppedFiles, target, onCancel, onAdopt }: ImportProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [input, setInput] = useState<string | File[]>('')
  const [results, setResults] = useState<ImportResult[]>([])
  const [match, setMatch] = useState(false)
  const [accepted, setAccepted] = useState(new Set<number>())
  const [progress, setProgress] = useState('')
  const [error, setError] = useState<string>()
  const files = typeof input === 'string' ? [] : input
  const multiple = files.length > 1 || results.length > 1
  const items = !multiple && results.length
    ? [{ ...results[0], name: target?.name || name.trim() || 'icon' }]
    : results
  const pending = new Map<number, ImportItem>()
  const eligible = items.map((item, index) => {
    if ('error' in item || !item.warning || accepted.has(index)) return item
    pending.set(index, item)
    return { source: item.source, name: item.name, error: '未采用处理后的图形。' }
  })
  const plan = target ? eligible : planImport(icons, eligible, match)
  const first = items[0]
  const svg = first && 'svg' in first ? first.svg : undefined
  const issue = error || (!multiple && first && 'error' in first ? first.error : undefined)
  useEffect(() => {
    if (target) dialog.current?.showModal()
    else dialog.current?.querySelector('input')?.focus()
  }, [])
  useEffect(() => {
    if (!input) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const sources = typeof input === 'string' ? [input] : input
      const checked = await checkImport(sources, controller.signal, (done, total) => {
        if (!controller.signal.aborted && done % 10 === 0) setProgress(done + ' / ' + total)
      }, !!target)
      if (controller.signal.aborted) return
      if (target && checked.length > 1) {
        setError('替换图形时请提供单枚图标的 SVG。')
        return
      }
      if (!target && checked.length === 1 && (checked[0].symbol || checked[0].packaged)) {
        setName(checked[0].name)
      }
      setResults(checked)
    }, typeof input === 'string' ? 180 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [input, target])

  function change(next: File[] | string) {
    if (next === input) return
    setResults([])
    setAccepted(new Set())
    setProgress('')
    setError(undefined)
    setInput(next)
    if (typeof next !== 'string') setName(next.length === 1 ? fileName(next[0]) : '')
  }

  // 面板已打开时也要在下一次交互前清掉上一批的检查结果和采用确认。
  useLayoutEffect(() => {
    if (droppedFiles) change(droppedFiles)
  }, [droppedFiles])

  const drop = useFileDrop(files => {
    if (target && files.length !== 1) {
      change('')
      setError('替换图形时请只选择一份 SVG。')
    } else {
      change(files)
    }
  })

  function adopt() {
    const message = onAdopt(plan)
    if (message) setError(message)
  }

  function review(index: number) {
    const item = items[index]
    if (!item || 'error' in item || !item.warning) return
    return (
      <div className="import-review">
        <p>{item.warning}</p>
        <label>
          <input type="checkbox" checked={accepted.has(index)} onChange={event => {
            const next = new Set(accepted)
            if (event.target.checked) next.add(index)
            else next.delete(index)
            setAccepted(next)
          }} />
          采用「{item.name}」处理后的图形
        </label>
      </div>
    )
  }

  const title = target ? '替换「' + target.name + '」的图形' : '导入 SVG 或随包 JSON'
  return (
    <dialog {...drop} className={target ? 'import-svg' : 'import-svg panel left-panel'} ref={dialog}
      id={target ? undefined : 'import-panel'} open={target ? undefined : true} aria-label={title}
      onCancel={onCancel} onKeyDown={event => { if (!target && event.key === 'Escape') onCancel() }}>
      <div className="import-title">
        <h2>{title}</h2>
        <button aria-label={target ? '关闭' : '收起导入'} onClick={onCancel}><X size={19} /></button>
      </div>
      <label className="import-file">
        <FileUp size={20} aria-hidden />
        <span>{files.length > 1 ? '已选择 ' + files.length + ' 份文件' : files[0]?.name || (target ? '选择文件或拖入一份 SVG' : '选择或拖入 SVG 文件或随包 icons.json')}</span>
        <input type="file" multiple={!target} aria-label="选择文件"
          accept={target ? '.svg,image/svg+xml' : '.svg,image/svg+xml,.json,application/json'} onChange={event => {
            const selected = Array.from(event.target.files ?? [])
            if (selected.length) change(selected)
            event.target.value = ''
          }} />
      </label>
      {files.length <= 1 && <label>或粘贴 SVG 源码
        <textarea spellCheck={false} value={typeof input === 'string' ? input : ''} rows={4}
          placeholder={'<svg viewBox="0 0 24 24"> … </svg>'} onChange={event => change(event.target.value)} />
      </label>}
      {multiple ? <ImportRows plan={plan} pending={pending} review={review} /> :
        <div className={target ? 'import-preview compare-svg' : 'import-preview'}>
          {target && (
            <>
              <div className="icon-preview">
                <img src={svgImage(target.svg)} alt="当前图形" width={52} height={52} />
              </div>
              <ArrowRight size={18} aria-hidden />
            </>
          )}
          <div className="icon-preview">
            {svg ? <img src={svgImage(svg)} alt={target ? '替换预览' : '导入预览'} width={52} height={52} /> :
              <Image size={23} aria-hidden />}
          </div>
          {!target && <label>图标名称
            <input value={name} placeholder="icon" onChange={event => setName(event.target.value)} />
          </label>}
        </div>}
      {!multiple && first && 'svg' in first && first.note && <p>{first.note}</p>}
      {!multiple && review(0)}
      {!target && <label className="import-match">
        <input type="checkbox" aria-label="按名称匹配替换" aria-describedby="match-case" checked={match} onChange={event => {
          setMatch(event.target.checked)
          setAccepted(new Set())
          setError(undefined)
        }} />
        按名称匹配替换
        <span id="match-case">区分大小写</span>
      </label>}
      {results.some(item => item.packaged) && <p>随包 JSON 只导入名称和图形。新增图标由当前项目分配码位，替换保留原码位。</p>}
      {issue ? <p role="alert">{issue}</p> :
        <p role="status">{input && !plan.length ? '正在检查 SVG… ' + (progress || '0 / ' + (files.length || 1)) :
          multiple ? summary(plan, pending.size) :
          pending.size ? '待确认 · 采用前不会更改图标库。' :
          target ? '仅替换图形，名称和字体码位保持不变。' :
          first ? action(plan[0]) : '仅在本机检查，确认入库后分配字体码位。'}</p>}
      <div className="import-actions">
        <button className="lib-action" onClick={onCancel}>取消</button>
        <button className="lib-action primary" disabled={!plan.some(item => 'svg' in item)} onClick={adopt}>
          {target ? '确认替换' : '确认入库'}
        </button>
      </div>
    </dialog>
  )
}
