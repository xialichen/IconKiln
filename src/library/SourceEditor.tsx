import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Copy, Image, X } from 'lucide-react'
import { graphicVersion, updateIcon, type Icon, type Project } from '../projects/project'
import { checkSources, svgImage, type CheckedSvg } from '../svg/check'
import './source-editor.css'

export interface SourceSession {
  refresh: () => Promise<unknown>
  commit?: (change: (project: Project) => Project | undefined) => Promise<boolean>
}

export function SourceEditor({ session, original, current, onClose }: {
  session: SourceSession
  current?: Icon
  original: Icon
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
  const changed = source !== original.svg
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

  const empty = !source.trim()
  const [inspection, setInspection] = useState<{ source: string; result: CheckedSvg }>()
  useEffect(() => {
    if (!changed || empty) return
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
  }, [source, changed, empty])
  const checked = inspection?.source === source ? inspection.result : undefined
  const error = empty ? '请输入 SVG 源码。' : checked && 'error' in checked ? checked.error : undefined
  const result = checked && 'svg' in checked ? checked : undefined
  const preview = changed ? result?.svg : original.svg

  const [saving, setSaving] = useState(false)
  const updated = current && graphicVersion(current) !== graphicVersion(original)
  const canReplace = !saving && current && !updated && result && (!result.warning || accepted) && session.commit

  async function commit() {
    if (!canReplace || !session.commit) return
    setSaving(true)
    const applied = await session.commit(project => {
      const target = project.icons.find(icon => icon.id === original.id)
      if (!target || graphicVersion(target) !== graphicVersion(original)) return
      return updateIcon(project, target, { svg: result.svg }).project
    })
    setSaving(false)
    if (applied) close()
  }

  const [copyMessage, setCopyMessage] = useState('')
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopyMessage(label + '已复制')
    } catch {
      setCopyMessage('无法写入剪贴板，请手动复制。')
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
      {updated && <p className="source-conflict" role="alert">图形已更新，不能用旧草稿替换。</p>}
      <div className="source-comparison">
        <figure>
          <div className="icon-preview">
            <img src={svgImage(current?.svg ?? original.svg)} alt={updated ? '库内新版' : '原图'} />
          </div>
          <figcaption>
            {updated ? '库内新版' : '原图'}
            {current && <button type="button" onClick={() => copy(current.svg, '库内 SVG')} title="复制库内 SVG">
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
      <label>SVG 源码
        <textarea ref={input} rows={7} spellCheck={false} value={source} readOnly={saving}
          aria-invalid={!!error} aria-describedby="source-message"
          onChange={event => {
            setCopyMessage('')
            setAccepted(false)
            setSource(event.target.value)
          }} />
      </label>
      <p id="source-message" role={error ? 'alert' : 'status'}>
        {error || (changed && !result ? '正在检查 SVG…' : result?.note || '草稿仅在本页保留。确认替换后，名称和字体码位保持不变。')}
      </p>
      {result?.warning && (
        <div className="import-review">
          <p>{result.warning}</p>
          <label>
            <input type="checkbox" checked={accepted} disabled={saving} onChange={event => setAccepted(event.target.checked)} />
            采用处理后的图形
          </label>
        </div>
      )}
      <div className="import-actions">
        <p className="source-copy-message" role="status">{copyMessage}</p>
        <button className="lib-action" disabled={saving} onClick={requestClose}>取消</button>
        <button className="lib-action primary" disabled={!canReplace} onClick={commit}>确认替换</button>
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
