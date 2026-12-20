import type { Icon, Project } from './project'

export const historyLimit = 50

// 索引指向同一份历史里的节点，redo 记录上一次走的分支。
export interface HistoryNode {
  parent: number | null
  redo: number | null
  icons: Icon[]
}

export interface ProjectHistory {
  current: number
  nodes: HistoryNode[]
}

export function historyOf(project: Project): ProjectHistory {
  return project.history ?? { current: 0, nodes: [{ parent: null, redo: null, icons: project.icons }] }
}

function recent(nodes: HistoryNode[]) {
  if (nodes.length <= historyLimit + 1) return nodes
  // 起点只有一个后继时直接前移。若起点处分叉，先移除最早的分支末端，
  // 保留连通的历史和刚添加的末端，绝不清理项目级码位记录。
  const fork = nodes.filter(node => node.parent === 0).length > 1
  const drop = fork ? nodes.findIndex(node => node.redo === null) : 0
  function reindex(index: number | null) {
    if (index === null || index === drop) return null
    return index > drop ? index - 1 : index
  }
  const kept = nodes.filter((_, index) => index !== drop).map(node => ({
    ...node, parent: reindex(node.parent), redo: reindex(node.redo),
  }))
  kept.forEach(({ parent }, index) => {
    if (parent !== null) kept[parent].redo ??= index
  })
  return kept
}

export function recordEdit(previous: Project, next: Project): Project {
  // 历史切换已经给出了新位置。一次确认只记录一个快照，沿用未改动图标的引用。
  if (previous.history !== next.history || previous.icons === next.icons) return next
  const history = historyOf(previous)
  const nodes = history.nodes.slice()
  const parent = history.current
  const current = nodes.length
  nodes[parent] = { ...nodes[parent], redo: current }
  nodes.push({ parent, redo: null, icons: next.icons })
  const kept = recent(nodes)
  return { ...next, history: { current: kept.length - 1, nodes: kept } }
}

export function visit(project: Project, current: number): Project {
  const nodes = historyOf(project).nodes.slice()
  // 直接选中旧分支的深层记录后，从任意祖先重做都沿用这条路线。
  let child = current
  while (true) {
    const { parent } = nodes[child]
    if (parent === null) break
    nodes[parent] = { ...nodes[parent], redo: child }
    child = parent
  }
  return { ...project, icons: nodes[current].icons, history: { current, nodes } }
}
