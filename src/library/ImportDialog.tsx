import { useEffect, useRef, useState } from 'react'
import { FileUp, Image, X } from 'lucide-react'
import { checkSvg, svgImage, type CheckedSvg } from '../svg/check'

interface ImportProps {
  onCancel: () => void
  onAdopt: (name: string, svg: string) => void
}

export function ImportDialog({ onCancel, onAdopt }: ImportProps) {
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
    if (next instanceof File) setName(next.name.replace(/\.svg$/i, ''))
  }

  return (
    <dialog className="import-svg" ref={dialog} aria-label="导入 SVG" onCancel={onCancel}>
      <div className="import-title">
        <h2>导入 SVG</h2>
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
      <div className="import-preview">
        <div className="icon-preview">
          {svg ? <img src={svgImage(svg)} alt="导入预览" width={52} height={52} /> : <Image size={23} aria-hidden />}
        </div>
        <label>图标名称
          <input value={name} placeholder="icon" onChange={event => setName(event.target.value)} />
        </label>
      </div>
      {result && 'error' in result ? <p role="alert">{result.error}</p> :
        <p role="status">{input && !result ? '正在检查 SVG…' : '仅在本机检查，确认入库后分配字体码位。'}</p>}
      <div className="import-actions">
        <button className="lib-action" onClick={onCancel}>取消</button>
        <button className="lib-action primary" disabled={!svg}
          onClick={() => svg && onAdopt(name.trim() || 'icon', svg)}>确认入库</button>
      </div>
    </dialog>
  )
}
