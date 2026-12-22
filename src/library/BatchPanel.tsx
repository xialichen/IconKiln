import type { ReactNode } from 'react'
import { Flag, Layers, X } from 'lucide-react'
import type { Icon, Project } from '../projects/project'

export function BatchPanel({ project, selection, selectMatches, onSelect, onClose }: {
  project: Project
  selection: Icon[]
  selectMatches: ReactNode
  onSelect: (ids: Set<string>) => void
  onClose: () => void
}) {
  const { icons, markSets, activeMarkSetId } = project
  const marked = icons.filter(icon => icon.markSetIds.includes(activeMarkSetId))
  const active = markSets.find(set => set.id === activeMarkSetId)!
  return (
    <section id="batch-panel" className="panel left-panel batch-panel" aria-label="批量操作"
      onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="import-title">
        <h2>批量操作</h2>
        <button autoFocus aria-label="收起批量操作" onClick={onClose}><X size={18} aria-hidden /></button>
      </div>
      <p aria-live="polite">已选 {selection.length} 枚图标</p>
      <div className="batch-selection">
        <button className="lib-action" disabled={!icons.length} onClick={() => onSelect(new Set(icons.map(icon => icon.id)))}>
          <Layers size={16} aria-hidden />选中全部 <span>{icons.length}</span>
        </button>
        {selectMatches}
        <button className="lib-action" disabled={!marked.length} onClick={() => onSelect(new Set(marked.map(icon => icon.id)))}>
          <Flag size={16} aria-hidden />选中已标记 <span>{marked.length}</span>
        </button>
      </div>
      <p>当前标记集 · {active.name}</p>
    </section>
  )
}
