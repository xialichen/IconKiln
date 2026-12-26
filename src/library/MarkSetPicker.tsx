import { useEffect, useRef, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import type { MarkSet, Project } from '../projects/project'
import './mark-sets.css'

interface Props {
  project: Project
  onEdit?: (next: Project) => void
}

function MarkSetDialog({ project, original, onEdit, onClose }: Props & { original?: MarkSet; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(original?.name ?? '')
  const name = draft.trim()
  const conflict = project.markSets.some(set => set.id !== original?.id && set.name === name)
  const disabled = !onEdit || !name || conflict || name === original?.name
  useEffect(() => { dialog.current?.showModal() }, [])

  return (
    <dialog className="mark-set-dialog" ref={dialog} aria-labelledby="mark-set-title" onClose={onClose}
      onKeyDown={event => event.stopPropagation()}>
      <form onSubmit={event => {
        event.preventDefault()
        if (disabled) return
        if (original) {
          const markSets = project.markSets.map(set => set.id === original.id ? { ...set, name } : set)
          onEdit({ ...project, markSets })
        } else {
          const created = { id: crypto.randomUUID(), name }
          onEdit({ ...project, markSets: [...project.markSets, created], activeMarkSetId: created.id })
        }
        dialog.current?.close()
      }}>
        <h2 id="mark-set-title">{original ? '重命名标记集' : '新建标记集'}</h2>
        <label>标记集名称
          <input value={draft} onChange={event => setDraft(event.target.value)} placeholder="例如，官网"
            onFocus={event => event.target.select()}
            aria-invalid={conflict} aria-describedby={conflict ? 'mark-set-error' : undefined} />
        </label>
        {conflict && <p id="mark-set-error" role="alert">已有同名标记集，请换一个名称。</p>}
        {!original && <p>创建后切换到新标记集。当前选区会保留，图标不会自动加标记。</p>}
        <div className="import-actions">
          <button type="button" className="lib-action" onClick={() => dialog.current?.close()}>取消</button>
          <button className="lib-action primary" disabled={disabled}>{original ? '保存名称' : '创建标记集'}</button>
        </div>
      </form>
    </dialog>
  )
}

export function MarkSetPicker({ project, onEdit, compact }: Props & { compact?: boolean }) {
  const [editing, setEditing] = useState<'create' | MarkSet>()
  const { markSets, activeMarkSetId } = project
  const active = markSets.find(set => set.id === activeMarkSetId)!
  return (
    <div className="mark-set-picker">
      <select aria-label="当前标记集" title={'当前标记集 · ' + active.name} value={activeMarkSetId} disabled={!onEdit}
        onKeyDown={event => {
          // 列表展开时，Esc 由选项处理，避免同时关闭批量操作或导出面板。
          if (event.key === 'Escape' && event.target instanceof HTMLOptionElement) event.stopPropagation()
        }}
        onChange={event => onEdit?.({ ...project, activeMarkSetId: event.target.value })}>
        <button type="button" aria-hidden>{active.name}</button>
        {markSets.map(set => <option key={set.id} value={set.id}>{set.name}</option>)}
      </select>
      {!compact && (
        <button aria-label="重命名标记集" title="重命名标记集" disabled={!onEdit} onClick={() => setEditing(active)}>
          <Pencil size={14} aria-hidden />
        </button>
      )}
      <button aria-label="新建标记集" title="新建标记集" disabled={!onEdit} onClick={() => setEditing('create')}>
        <Plus size={16} aria-hidden />
      </button>
      {editing && <MarkSetDialog project={project} original={editing === 'create' ? undefined : editing}
        onEdit={onEdit} onClose={() => setEditing(undefined)} />}
    </div>
  )
}
