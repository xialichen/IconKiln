import { useEffect, useRef, useState } from 'react'
import { Image, X } from 'lucide-react'
import type { Icon } from '../projects/project'
import { checkSources, svgImage, type CheckedSvg } from '../svg/check'
import './source-editor.css'

export function SourceEditor({ original, onReplace, onClose }: {
  original: Icon
  onReplace?: (svg: string) => void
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

  const canReplace = result && (!result.warning || accepted) && onReplace

  function commit() {
    if (!canReplace) return
    onReplace(result.svg)
    close()
  }

  function requestClose() {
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
        <h2 id="source-title">编辑「{original.name}」的 SVG 源码</h2>
        <button aria-label="关闭" onClick={requestClose}><X size={19} /></button>
      </div>
      <div className="source-comparison">
        <figure>
          <div className="icon-preview"><img src={svgImage(original.svg)} alt="原图" /></div>
          <figcaption>原图</figcaption>
        </figure>
        <figure>
          <div className="icon-preview">
            {preview ? <img src={svgImage(preview)} alt="替换预览" /> : <Image size={24} aria-hidden />}
          </div>
          <figcaption>替换预览</figcaption>
        </figure>
      </div>
      <label>SVG 源码
        <textarea ref={input} rows={7} spellCheck={false} value={source}
          aria-invalid={!!error} aria-describedby="source-message"
          onChange={event => {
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
            <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
            采用处理后的图形
          </label>
        </div>
      )}
      <div className="import-actions">
        <button className="lib-action" onClick={requestClose}>取消</button>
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
