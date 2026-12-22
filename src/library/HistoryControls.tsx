import type { Ref } from 'react'
import { GitBranch, History, Redo2, Undo2, X } from 'lucide-react'
import { historyLimit, historyOf, sameList, visit, type HistoryNode } from '../projects/history'
import type { Project } from '../projects/project'
import { svgImage } from '../svg/check'
import './history.css'

function describe(node: HistoryNode, nodes: HistoryNode[]) {
  if (node.parent === null) return { label: '起点', icon: node.icons[0] }
  const { icons: before, markSets } = nodes[node.parent]
  if (node.markSets !== markSets) {
    const changed = node.markSets.find((set, index) => set.name !== markSets[index]?.name || set.id !== markSets[index]?.id)
    if (changed) {
      const original = markSets.find(set => set.id === changed.id)
      if (!original) return { label: '新建标记集 · ' + changed.name }
      if (original.name !== changed.name) return { label: '重命名标记集 · ' + original.name + ' → ' + changed.name }
    }
  }
  const after = node.icons
  if (after.length < before.length) {
    const icon = before.find((item, index) => item.id !== after[index]?.id)!
    const count = before.length - after.length
    const label = '删除 ' + count + ' 枚图标' + (count === 1 ? ' · ' + icon.name : '')
    return { label, icon }
  }
  const changes = after.filter((icon, index) => {
    const original = before[index]
    return original?.id !== icon.id || original.name !== icon.name || original.svg !== icon.svg ||
      !sameList(original.markSetIds, icon.markSetIds) || !sameList(original.tags, icon.tags) || original.note !== icon.note
  })
  const icon = changes[0]
  if (!icon) return { label: '更新图标库', icon }
  const original = before.find(item => item.id === icon.id)
  if (original && !sameList(original.markSetIds, icon.markSetIds)) {
    const added = icon.markSetIds.length > original.markSetIds.length
    const set = node.markSets.find(set => original.markSetIds.includes(set.id) !== icon.markSetIds.includes(set.id))
    const target = changes.length > 1 ? changes.length + ' 枚图标' : icon.name
    return { label: (added ? '标记 ' : '取消标记 ') + target + (set ? ' · ' + set.name : ''), icon }
  }
  if (changes.length > 1) {
    if (after.length === before.length && after.some((item, i) => item.id !== before[i].id)) {
      return { label: '调整图标顺序', icon }
    }
    const action = original && original.name !== icon.name ? '批量改名 ' : '批量更新 '
    return { label: action + changes.length + ' 枚图标', icon }
  }
  if (original && !sameList(original.tags, icon.tags)) {
    return { label: (icon.tags.length > original.tags.length ? '添加标签 · ' : '移除标签 · ') + icon.name, icon }
  }
  if (original && original.note !== icon.note) return { label: '修改备注 · ' + icon.name, icon }
  const action = !original ? '入库 ' : original.name !== icon.name ? '改名为 ' : '替换 '
  return { label: action + icon.name, icon }
}

export function HistoryPanel({ project, onEdit, onClose }: {
  project: Project
  onEdit?: (next: Project) => void
  onClose: () => void
}) {
  const { current, nodes } = historyOf(project)
  return (
    <dialog open id="history-panel" aria-label="历史记录" className="panel right-panel history-dialog"
      onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="import-title">
        <h2>历史记录</h2>
        <button autoFocus aria-label="收起历史" onClick={onClose}><X size={19} /></button>
      </div>
      <p>选择一步回到当时的图标库。回退后继续编辑会创建新分支。所有分支共保留最近 {historyLimit} 步改动。</p>
      <div className="history-list">
        {nodes.map((node, index) => {
          const { label, icon } = describe(node, nodes)
          const fork = node.parent !== null && nodes.some(other => other !== node && other.parent === node.parent)
          return (
            <button key={index} onClick={() => { onEdit?.(visit(project, index)); onClose() }} disabled={!onEdit || index === current}
              aria-current={index === current ? 'step' : undefined}>
              <span>#{index}</span>
              {icon ? <img src={svgImage(icon.svg)} alt="" width={30} height={30} /> : <span />}
              <span className="history-change">
                {label}
                {fork && <small><GitBranch size={13} aria-hidden />从 #{node.parent} 分支</small>}
              </span>
              <span>{index === current ? '当前' : node.icons.length + ' 枚'}</span>
            </button>
          )
        }).reverse()}
      </div>
    </dialog>
  )
}

export function HistoryControls({ project, onEdit, open, onToggle, ref }: {
  project: Project
  onEdit?: (next: Project) => void
  open: boolean
  onToggle: () => void
  ref: Ref<HTMLButtonElement>
}) {
  const history = historyOf(project)
  const { parent, redo } = history.nodes[history.current]
  function goTo(index: number | null) {
    if (index !== null) onEdit?.(visit(project, index))
    if (open) onToggle()
  }
  return (
    <div className="history-controls">
      <button aria-label="撤销" title="撤销" disabled={!onEdit || parent === null} onClick={() => goTo(parent)}>
        <Undo2 size={17} aria-hidden />
      </button>
      <button aria-label="重做" title="重做" disabled={!onEdit || redo === null} onClick={() => goTo(redo)}>
        <Redo2 size={17} aria-hidden />
      </button>
      <button ref={ref} aria-label="历史记录" title="历史记录" aria-expanded={open}
        aria-controls="history-panel" onClick={onToggle}>
        <History size={17} aria-hidden />
      </button>
    </div>
  )
}
