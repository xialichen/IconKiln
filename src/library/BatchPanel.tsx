import { useState, type ReactNode } from 'react'
import { Flag, FlagOff, Layers, X } from 'lucide-react'
import type { Icon, Project } from '../projects/project'
import { BatchOrder } from './BatchOrder'
import { BatchRename } from './BatchRename'
import { MarkSetPicker } from './MarkSetPicker'

export function BatchPanel({ project, selection, selectMatches, onSelect, onClose, onEdit, markedCount, onMark }: {
  project: Project
  selection: Icon[]
  selectMatches: ReactNode
  onSelect: (ids: Set<string>) => void
  onClose: () => void
  onEdit?: (next: Project) => void
  markedCount: number
  onMark: (add: boolean) => void
}) {
  const { icons, activeMarkSetId } = project
  const [scope, setScope] = useState<'selection' | 'all'>('selection')
  const targets = scope === 'selection' ? selection : icons
  const marked = icons.filter(icon => icon.markSetIds.includes(activeMarkSetId))
  const unmarkedCount = selection.length - markedCount
  return (
    <section id="batch-panel" className="panel left-panel batch-panel" aria-label="批量操作"
      onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="import-title">
        <h2>批量操作</h2>
        <button autoFocus aria-label="收起批量操作" onClick={onClose}><X size={18} aria-hidden /></button>
      </div>
      <p aria-live="polite">已选 {selection.length} 枚图标</p>
      <p>拖动框选，按住 Ctrl 或 ⌘ 可逐枚点选。</p>
      <div className="batch-selection">
        <button className="lib-action" disabled={!icons.length} onClick={() => onSelect(new Set(icons.map(icon => icon.id)))}>
          <Layers size={16} aria-hidden />选中全部 <span>{icons.length}</span>
        </button>
        {selectMatches}
        <button className="lib-action" disabled={!marked.length} onClick={() => onSelect(new Set(marked.map(icon => icon.id)))}>
          <Flag size={16} aria-hidden />选中已标记 <span>{marked.length}</span>
        </button>
      </div>
      <div className="panel-mark-set">
        标记集
        <MarkSetPicker project={project} onEdit={onEdit} />
      </div>
      <div className="batch-selection batch-marks">
        <button className="lib-action" disabled={!onEdit || !unmarkedCount} onClick={() => onMark(true)}>
          <Flag size={15} aria-hidden />加标记 <span>{unmarkedCount}</span>
        </button>
        <button className="lib-action" disabled={!onEdit || !markedCount} onClick={() => onMark(false)}>
          <FlagOff size={15} aria-hidden />取消标记 <span>{markedCount}</span>
        </button>
      </div>
      <fieldset className="batch-scope">
        <legend>批量范围</legend>
        <div className="panel-scopes">
          <label>
            <input type="radio" name="batch-scope" checked={scope === 'selection'} onChange={() => setScope('selection')} />
            选中项 <span aria-hidden>{selection.length}</span>
          </label>
          <label>
            <input type="radio" name="batch-scope" checked={scope === 'all'} onChange={() => setScope('all')} />
            全库 <span aria-hidden>{icons.length}</span>
          </label>
        </div>
      </fieldset>
      <BatchRename project={project} targets={targets} onEdit={onEdit} />
      <BatchOrder project={project} targets={targets} onEdit={onEdit} />
    </section>
  )
}
