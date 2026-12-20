import { checkHistoryBudget, encodeBackup } from './backupJson'
import { historyOf } from './history'
import { colorOf, defaultExportSettings, type Icon, type Project } from './project'

function snapshot(project: Project) {
  const { current, nodes } = historyOf(project)
  checkHistoryBudget(nodes.map(node => node.icons))
  const { scope, prefix, suffix, codepointSuffix, perIconClass } = project.exportSettings ?? defaultExportSettings
  // IndexedDB 保留各步之间的对象引用。未编辑的图标只写一次，顺序由各步单独记录。
  const icons: Required<Omit<Icon, 'graphicId'>>[] = []
  const indices = new Map<Icon, number>()
  function index(icon: Icon) {
    const existing = indices.get(icon)
    if (existing !== undefined) return existing
    const { id, name, svg, codepoint, marked = false } = icon
    indices.set(icon, icons.length)
    return icons.push({ id, name, svg, codepoint, marked }) - 1
  }
  const history = {
    current,
    nodes: nodes.map(({ parent, redo, icons }) => ({ parent, redo, order: icons.map(index) })),
  }
  const codepoints: Project['codepoints'] = {}
  for (const [key, owner] of Object.entries(project.codepoints)) {
    if (/^[1-9]\d*$/.test(key) && typeof owner === 'string') codepoints[Number(key)] = owner
  }
  return {
    kind: 'iconkiln.project', version: 1,
    project: {
      sourceId: project.sourceId ?? project.id, name: project.name, color: colorOf(project).id,
      exportSettings: { scope, prefix, suffix, codepointSuffix, perIconClass },
      codepoints, order: project.icons.map(index),
    },
    icons, history,
  }
}

export type BackupFile = ReturnType<typeof snapshot>

export function downloadBackup(project: Project) {
  const file = encodeBackup(snapshot(project))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  const name = Array.from(project.name).slice(0, 48).join('').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  link.download = 'IconKiln-' + name + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
