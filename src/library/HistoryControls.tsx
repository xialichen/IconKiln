import { useEffect, useRef, useState } from 'react'
import { GitBranch, History, Redo2, Undo2, X } from 'lucide-react'
import { historyLimit, historyOf, sameList, visit, type HistoryNode, type ProjectHistory } from '../projects/history'
import type { Project } from '../projects/project'
import { svgImage } from '../svg/check'
import './history.css'

function describe(node: HistoryNode, nodes: HistoryNode[]) {
  if (node.parent === null) return { label: '起点', icon: node.icons[0] }
  const before = nodes[node.parent].icons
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
      !sameList(original.markSetIds, icon.markSetIds)
  })
  const icon = changes[0]
  if (changes.length > 1) return { label: '批量更新 ' + changes.length + ' 枚图标', icon }
  if (!icon) return { label: '更新图标库', icon }
  const original = before.find(item => item.id === icon.id)
  if (original && !sameList(original.markSetIds, icon.markSetIds)) {
    return { label: (icon.markSetIds.length > original.markSetIds.length ? '标记 ' : '取消标记 ') + icon.name, icon }
  }
  const action = !original ? '入库 ' : original.name !== icon.name ? '改名为 ' : '替换 '
  return { label: action + icon.name, icon }
}

function HistoryDialog({ history, onVisit, onClose }: {
  history: ProjectHistory
  onVisit: (index: number) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const { current, nodes } = history
  return (
    <dialog ref={dialog} aria-label="历史记录" onCancel={onClose} className="history-dialog">
      <div className="import-title">
        <h2>历史记录</h2>
        <button aria-label="关闭" onClick={onClose}><X size={19} /></button>
      </div>
      <p>选择一步回到当时的图标库。回退后继续编辑会创建新分支。所有分支共保留最近 {historyLimit} 步改动。</p>
      <div className="history-list">
        {nodes.map((node, index) => {
          const { label, icon } = describe(node, nodes)
          const fork = node.parent !== null && nodes.some(other => other !== node && other.parent === node.parent)
          return (
            <button key={index} onClick={() => onVisit(index)} disabled={index === current}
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

export function HistoryControls({ project, onEdit }: { project: Project; onEdit?: (next: Project) => void }) {
  const [open, setOpen] = useState(false)
  const history = historyOf(project)
  const { parent, redo } = history.nodes[history.current]
  function goTo(index: number | null) {
    if (index !== null) onEdit?.(visit(project, index))
    setOpen(false)
  }
  return (
    <div className="history-controls">
      <button aria-label="撤销" title="撤销" disabled={!onEdit || parent === null} onClick={() => goTo(parent)}>
        <Undo2 size={17} aria-hidden />
      </button>
      <button aria-label="重做" title="重做" disabled={!onEdit || redo === null} onClick={() => goTo(redo)}>
        <Redo2 size={17} aria-hidden />
      </button>
      <button aria-label="历史记录" title="历史记录" disabled={!onEdit} onClick={() => setOpen(true)}>
        <History size={17} aria-hidden />
      </button>
      {open && <HistoryDialog history={history} onVisit={goTo} onClose={() => setOpen(false)} />}
    </div>
  )
}
