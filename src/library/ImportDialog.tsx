import { useEffect, useRef, useState } from 'react'
import { ArrowRight, FileUp, Image, X } from 'lucide-react'
import type { Icon } from '../projects/project'
import { checkSvg, svgImage, type CheckedSvg } from '../svg/check'

interface ImportProps {
  target?: Icon
  onCancel: () => void
  onAdopt: (name: string, svg: string) => string | void
}

export function ImportDialog({ target, onCancel, onAdopt }: ImportProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [input, setInput] = useState<string | File>('')
  const [result, setResult] = useState<CheckedSvg>()
  const svg = result && 'svg' in result ? result.svg : undefined
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (!input) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const checked = await checkSvg(input, controller.signal)
      if (!controller.signal.aborted) setResult(checked)
    }, typeof input === 'string' ? 180 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [input])

  function change(next: File | string) {
    if (next === input) return
    setResult(undefined)
    setInput(next)
    if (!target && next instanceof File) setName(next.name.replace(/\.svg$/i, ''))
  }

  function adopt() {
    if (!svg) return
    const error = onAdopt(target?.name || name.trim() || 'icon', svg)
    if (error) setResult({ error })
  }

  const title = target ? '替换「' + target.name + '」的图形' : '导入 SVG'
  return (
    <dialog className="import-svg" ref={dialog} aria-label={title} onCancel={onCancel}>
      <div className="import-title">
        <h2>{title}</h2>
        <button aria-label="关闭" onClick={onCancel}><X size={19} /></button>
      </div>
      <label className="import-file">
        <FileUp size={20} aria-hidden />
        <span>{input instanceof File ? input.name : '选择文件'}</span>
        <input type="file" aria-label="选择文件" accept=".svg,image/svg+xml" onChange={event => {
          const file = event.target.files?.[0]
          if (file) change(file)
          event.target.value = ''
        }} />
      </label>
      <label>或粘贴 SVG 源码
        <textarea spellCheck={false} value={typeof input === 'string' ? input : ''} rows={4}
          placeholder={'<svg viewBox="0 0 24 24"> … </svg>'} onChange={event => change(event.target.value)} />
      </label>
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
      </div>
      {result && 'error' in result ? <p role="alert">{result.error}</p> :
        <p role="status">{input && !result ? '正在检查 SVG…' :
          target ? '仅替换图形，名称和字体码位保持不变。' : '仅在本机检查，确认入库后分配字体码位。'}</p>}
      <div className="import-actions">
        <button className="lib-action" onClick={onCancel}>取消</button>
        <button className="lib-action primary" disabled={!svg} onClick={adopt}>
          {target ? '确认替换' : '确认入库'}
        </button>
      </div>
    </dialog>
  )
}
