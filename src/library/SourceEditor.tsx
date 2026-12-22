import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Copy, Image, X } from 'lucide-react'
import { graphicVersion, updateIcon, type Icon, type Project } from '../projects/project'
import { checkSources, svgImage, type CheckedSvg } from '../svg/check'
import { importIcons } from './addIcon'
import './source-editor.css'

export type SourceOutcome = 'applied' | 'blocked' | 'failed'

export interface SourceSession {
  projectDeleted: boolean
  recovery?: ReactNode
  refresh: () => Promise<unknown>
  commit?: (change: (project: Project) => Project | undefined) => Promise<SourceOutcome>
}

export function SourceEditor({ session, original, current, onAdded, onClose }: {
  session: SourceSession
  current?: Icon
  original: Icon
  onAdded: (id: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const discard = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [source, setSource] = useState(original.svg)
  useEffect(() => {
    dialog.current?.showModal()
    input.current?.focus()
  }, [])

  const refresh = useEffectEvent(() => {
    if (!document.hidden) void session.refresh()
  })
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const [accepted, setAccepted] = useState(false)
  // textarea 读取时统一为 LF，比较时忽略这一差异，库内 SVG 保留原换行。
  const changed = source !== original.svg && source !== original.svg.replace(/\r\n?/g, '\n')
  useEffect(() => {
    if (!changed) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  useEffect(() => {
    // 即使浏览器把工作台留在往返缓存，也不保留本页草稿。
    window.addEventListener('pagehide', onClose)
    return () => window.removeEventListener('pagehide', onClose)
  }, [onClose])

  const conflict = !current ? '原图标已删除'
    : graphicVersion(current) !== graphicVersion(original) ? '图形已更新' : ''
  const check = changed || !!conflict
  const deleted = session.projectDeleted
  const comparison = !current || deleted ? '原图快照' : conflict ? '库内新版' : '原图'
  const empty = !source.trim()
  const [inspection, setInspection] = useState<{ source: string; result: CheckedSvg }>()
  useEffect(() => {
    if (!check || empty) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const [group] = await checkSources([source], controller.signal)
      if (controller.signal.aborted) return
      const result = group.length === 1 ? group[0] : { error: '请提供单枚图标的 SVG。' }
      setInspection({ source, result })
    }, 150)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [source, check, empty])
  const checked = inspection?.source === source ? inspection.result : undefined
  const error = empty ? '请输入 SVG 源码。' : checked && 'error' in checked ? checked.error : undefined
  const result = checked && 'svg' in checked ? checked : undefined
  const preview = changed ? result?.svg : original.svg
  const hint = !session.commit ? '草稿仅在本页保留，不会写入项目备份。'
    : conflict ? '另存将分配新码位，其他图标保持不变。'
    : '草稿仅在本页保留。确认替换后，名称和字体码位保持不变。'

  const [saving, setSaving] = useState(false)
  const [retryAsNew, setRetryAsNew] = useState<boolean>()
  const retry = retryAsNew === !!conflict
  const [issue, setIssue] = useState('')
  const ready = !saving && result && (!result.warning || accepted)

  async function commit(asNew: boolean) {
    if (!ready || !session.commit || asNew !== !!conflict) return
    setSaving(true)
    setIssue('')
    setRetryAsNew(undefined)
    let added: string | undefined
    let exhausted = false
    const outcome = await session.commit(project => {
      const target = project.icons.find(icon => icon.id === original.id)
      if (asNew) {
        const next = importIcons(project, [{ name: target?.name ?? original.name, svg: result.svg }])
        added = next?.icons.at(-1)?.id
        exhausted = !next
        return next
      }
      if (!target || graphicVersion(target) !== graphicVersion(original)) return
      return updateIcon(project, target, { svg: result.svg }).project
    })
    setSaving(false)
    if (exhausted) setIssue('项目的字体码位已耗尽。请复制草稿，另建项目后入库。')
    if (outcome === 'failed') setRetryAsNew(asNew)
    if (outcome !== 'applied') return
    if (added) onAdded(added)
    close()
  }

  const [copyMessage, setCopyMessage] = useState('')
  const [manual, setManual] = useState<string>()
  async function copy(text: string, label: '草稿' | '库内 SVG') {
    setManual(undefined)
    try {
      await navigator.clipboard.writeText(text)
      setCopyMessage(label + '已复制')
    } catch {
      setCopyMessage('无法写入剪贴板，请手动复制。')
      if (label === '草稿') {
        input.current?.focus()
        input.current?.select()
      } else setManual(text)
    }
  }

  function requestClose() {
    if (saving) return
    if (changed) discard.current?.showModal()
    else close()
  }

  function resume() {
    discard.current?.close()
    input.current?.focus()
  }

  function close() {
    discard.current?.close()
    dialog.current?.close()
    onClose()
  }

  return (
    <dialog ref={dialog} className="import-svg source-editor" aria-labelledby="source-title"
      onCancel={event => { event.preventDefault(); requestClose() }}>
      <div className="import-title">
        <h2 id="source-title">编辑「{current?.name ?? original.name}」的 SVG 源码</h2>
        <button aria-label="关闭" disabled={saving} onClick={requestClose}><X size={19} /></button>
      </div>
      {session.recovery}
      {deleted && <p className="source-conflict" role="alert">另一页已删除此项目。请复制草稿后再离开。</p>}
      {session.commit && conflict && <p className="source-conflict" role="alert">{conflict}。请复制草稿，或另存为新图标。</p>}
      <div className="source-comparison">
        <figure>
          <div className="icon-preview">
            <img src={svgImage(current?.svg ?? original.svg)} alt={comparison} />
          </div>
          <figcaption>
            {comparison}
            {session.commit && current && <button type="button" onClick={() => copy(current.svg, '库内 SVG')} title="复制库内 SVG">
              <Copy size={14} aria-hidden />复制 SVG
            </button>}
          </figcaption>
        </figure>
        <figure>
          <div className="icon-preview">
            {preview ? <img src={svgImage(preview)} alt="替换预览" /> : <Image size={24} aria-hidden />}
          </div>
          <figcaption>
            替换预览
            <button type="button" onClick={() => copy(source, '草稿')}>
              <Copy size={14} aria-hidden />复制草稿
            </button>
          </figcaption>
        </figure>
      </div>
      {session.commit && manual && current?.svg === manual && (
        <label>库内 SVG
          <textarea autoFocus readOnly rows={2} onFocus={event => event.target.select()} value={manual} />
        </label>
      )}
      <label>SVG 源码
        <textarea ref={input} rows={7} spellCheck={false} value={source} readOnly={saving || deleted}
          aria-invalid={!!error} aria-describedby="source-message"
          onChange={event => {
            setCopyMessage('')
            setManual(undefined)
            setRetryAsNew(undefined)
            setAccepted(false)
            setSource(event.target.value)
          }} />
      </label>
      <p id="source-message" role={error ? 'alert' : 'status'}>
        {error || (check && !result ? '正在检查 SVG…' : result?.note || hint)}
      </p>
      {session.commit && result?.warning && (
        <div className="import-review">
          <p>{result.warning}</p>
          <label>
            <input type="checkbox" checked={accepted} disabled={saving} onChange={event => setAccepted(event.target.checked)} />
            采用处理后的图形
          </label>
        </div>
      )}
      {retry && <p role="alert">保存失败，已保留草稿。请检查存储空间和权限后重试。</p>}
      {issue && <p role="alert">{issue}</p>}
      <div className="import-actions">
        <p className="source-copy-message" role="status">{copyMessage}</p>
        <button className="lib-action" disabled={saving} onClick={requestClose}>取消</button>
        {session.commit && <>
          {conflict && <button className="lib-action primary" disabled={!ready} onClick={() => commit(true)}>
            {retry ? '重试保存' : '另存为新图标'}
          </button>}
          <button className={conflict ? 'lib-action' : 'lib-action primary'}
            disabled={!ready || !changed || !!conflict} onClick={() => commit(false)}>
            {retry && !conflict ? '重试保存' : '确认替换'}
          </button>
        </>}
      </div>
      <dialog ref={discard} className="delete-icon" aria-labelledby="discard-title"
        onCancel={event => { event.stopPropagation(); event.preventDefault(); resume() }}>
        <h2 id="discard-title">放弃修改？</h2>
        <p>未提交的源码草稿会丢失。库内 SVG 保持不变。</p>
        <div className="import-actions">
          <button className="lib-action" onClick={resume}>继续编辑</button>
          <button className="lib-action danger" onClick={close}>放弃修改</button>
        </div>
      </dialog>
    </dialog>
  )
}
