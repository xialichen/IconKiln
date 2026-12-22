import type { Icon, MarkSet, Project } from './project'

export const historyLimit = 50

// 索引指向同一份历史里的节点，redo 记录上一次走的分支。
export interface HistoryNode {
  parent: number | null
  redo: number | null
  icons: Icon[]
  markSets: MarkSet[]
}

export interface ProjectHistory {
  current: number
  nodes: HistoryNode[]
}

export function historyOf(project: Project): ProjectHistory {
  const { icons, markSets } = project
  return project.history ?? { current: 0, nodes: [{ parent: null, redo: null, icons, markSets }] }
}

export function sameList(a: string[], b: string[]) {
  return a === b || (a.length === b.length && a.every((item, i) => item === b[i]))
}

export function sameMetadata(a: Icon, b: Icon) {
  return a.name === b.name && a.note === b.note && sameList(a.markSetIds, b.markSetIds) && sameList(a.tags, b.tags)
}

// 备份与旧项目只记录图标表及历史引用。在刚读出的副本上沿父节点补齐版本。
// 图形、名称和整理信息全相同却另有一条记录时，
// 用户曾明确换入相同的 SVG。用历史位置区分它，确保两个标签页读到同一个版本。
export function restoreGraphicVersions(project: Project) {
  const { nodes } = historyOf(project)
  nodes.forEach(({ icons, parent }, step) => {
    if (parent === null) return
    const previous = nodes[parent].icons
    let byId: Map<string, Icon> | undefined
    icons.forEach((icon, i) => {
      if (icon.graphicId || previous[i] === icon) return
      byId ??= new Map(previous.map(item => [item.id, item]))
      const before = byId.get(icon.id)
      if (!before || before === icon) return
      if (before.svg !== icon.svg || sameMetadata(before, icon)) {
        icon.graphicId = icon.id + ':' + step
      } else if (before.graphicId) icon.graphicId = before.graphicId
    })
  })
  return project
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
  if (previous.history !== next.history || (previous.icons === next.icons && previous.markSets === next.markSets)) return next
  const history = historyOf(previous)
  const nodes = history.nodes.slice()
  const parent = history.current
  const current = nodes.length
  nodes[parent] = { ...nodes[parent], redo: current }
  nodes.push({ parent, redo: null, icons: next.icons, markSets: next.markSets })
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
  const { icons, markSets } = nodes[current]
  const activeMarkSetId = markSets.some(set => set.id === project.activeMarkSetId)
    ? project.activeMarkSetId : markSets[0].id
  return { ...project, icons, markSets, activeMarkSetId, history: { current, nodes } }
}
