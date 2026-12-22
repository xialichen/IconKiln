import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Icon, IconChange } from '../projects/project'
import './icon-metadata.css'

export function IconMetadata({ icon: { tags, note }, onEdit }: {
  icon: Icon
  onEdit?: (change: IconChange) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState('')
  const tag = draft.trim()
  const duplicate = tags.includes(tag)

  return (
    <div className="icon-metadata">
      <form onSubmit={event => {
        event.preventDefault()
        if (!onEdit || !tag || duplicate) return
        onEdit({ tags: [...tags, tag] })
        setDraft('')
        input.current?.focus()
      }}>
        <label htmlFor="icon-tag">标签</label>
        <div className="tag-field">
          <input id="icon-tag" ref={input} placeholder="按 Enter 添加" autoComplete="off" disabled={!onEdit}
            aria-invalid={duplicate} aria-describedby={duplicate ? 'tag-error' : undefined}
            value={draft} onChange={event => setDraft(event.target.value)} />
          <button aria-label="添加标签" title="添加标签" disabled={!onEdit || !tag || duplicate}>
            <Plus size={16} aria-hidden />
          </button>
        </div>
        {duplicate && <p id="tag-error" role="alert">标签已存在</p>}
      </form>
      {tags.length > 0 && (
        <div className="icon-tags">
          {tags.map(item => (
            <button key={item} aria-label={'移除标签 ' + item} title={'移除标签 ' + item}
              disabled={!onEdit} onClick={() => {
                onEdit?.({ tags: tags.filter(value => value !== item) })
                input.current?.focus()
              }}>
              {item}<X size={13} aria-hidden />
            </button>
          ))}
        </div>
      )}
      <div className="note-label">
        <label htmlFor="icon-note">备注</label>
        <small id="note-hint">离开输入框时保存</small>
      </div>
      <textarea key={note} id="icon-note" aria-describedby="note-hint" rows={2} placeholder="记录使用场景或修改说明"
        readOnly={!onEdit} defaultValue={note} onBlur={event => {
          const value = event.currentTarget.value
          // 文本框以 LF 读出换行，查看含 CRLF 的备份备注不应改写原文或增加历史。
          if (value !== note.replace(/\r\n?/g, '\n')) onEdit?.({ note: value })
        }} />
    </div>
  )
}
