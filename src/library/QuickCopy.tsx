import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { Icon } from '../projects/project'
import { svgImage } from '../svg/check'

const formats = {
  SVG: (icons: Icon[]) => icons.map(icon => icon.svg).join('\n\n'),
  名称: (icons: Icon[]) => icons.map(icon => icon.name).join(' '),
  字体字符: (icons: Icon[]) => icons.map(icon => String.fromCodePoint(icon.codepoint)).join(' '),
  'Data URI': (icons: Icon[]) => icons.map(icon => svgImage(icon.svg)).join('\n'),
}
type Format = keyof typeof formats
type Status = 'idle' | 'pending' | 'copied' | { label: string; text: string }

export function QuickCopy({ selection }: { selection: Icon[] }) {
  const [format, setFormat] = useState<Format>('SVG')
  const label = format === 'SVG' || format === 'Data URI' ? '复制 ' + format : '复制' + format
  const [status, setStatus] = useState<Status>('idle')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (typeof status === 'object') dialog.current?.showModal()
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    const text = formats[format](selection)
    setStatus('pending')
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus({ label, text })
    }
  }

  return (
    <div className="quick-copy">
      <button className="lib-action" aria-label={label} title={label}
        onClick={copy} disabled={!selection.length || status === 'pending'}>
        {status === 'copied' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      </button>
      <select aria-label="复制格式" title="复制格式" value={format} disabled={status === 'pending'}
        onChange={event => { setFormat(event.target.value as Format); setStatus('idle') }}>
        {Object.keys(formats).map(name => <option key={name}>{name}</option>)}
      </select>
      {status === 'copied' && <span role="status">已复制</span>}
      {typeof status === 'object' && (
        <dialog ref={dialog} className="import-svg" aria-labelledby="copy-title" aria-describedby="copy-help"
          onClose={() => setStatus('idle')}>
          <div className="import-title"><h2 id="copy-title">手动{status.label}</h2></div>
          <p id="copy-help">无法写入剪贴板。请按 Ctrl+C 或右键复制选中的内容。</p>
          <textarea readOnly rows={6} value={status.text} aria-label="复制内容" onFocus={event => event.target.select()} />
          <div className="import-actions">
            <button className="lib-action" onClick={() => dialog.current?.close()}>关闭</button>
          </div>
        </dialog>
      )}
    </div>
  )
}
