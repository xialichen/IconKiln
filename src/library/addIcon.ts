import { changeIcon, type Icon, type Project } from '../projects/project'
import type { CheckedSvg } from '../svg/check'

// 从首枚图标的 U+F001 起步，先用完基本平面的私用区，再使用两个补充私用区。
const privateUse = [[0xf001, 0xf8ff], [0xe000, 0xf000], [0xf0000, 0xffffd], [0x100000, 0x10fffd]]

export function isPrivateCodepoint(value: number) {
  return Number.isInteger(value) && privateUse.some(([first, last]) => value >= first && value <= last)
}

function* availableCodepoints(codepoints: Project['codepoints']) {
  for (const [first, last] of privateUse) {
    for (let cp = first; cp <= last; cp++) if (!(cp in codepoints)) yield cp
  }
}

export type ImportItem = { source: string; name: string; replaceIndex?: number } & CheckedSvg

export function iconNameAllocator(taken: Iterable<string>) {
  const names = new Set(taken)
  const suffixes = new Map<string, number>()
  return (base: string) => {
    let name = base
    let suffix = suffixes.get(base) ?? 1
    while (names.has(name)) name = base + suffix++
    suffixes.set(base, suffix)
    names.add(name)
    return name
  }
}

export function planImport(icons: Icon[], items: ImportItem[], match = false): ImportItem[] {
  if (!items.length) return []
  const existing = new Map(icons.map((icon, index) => [icon.name, index]))
  // 匹配替换时只有同批中先通过检查的输入占用名称，失败项不会拦住后续有效输入。
  const names = new Set<string>()
  const reserveName = iconNameAllocator(existing.keys())
  return items.map(item => {
    if ('error' in item) return item
    const base = item.name
    if (match) {
      if (names.has(base)) {
        return { name: base, source: item.source, error: '同批已有同名图标，请改名或单独导入。' }
      }
      names.add(base)
      return { ...item, replaceIndex: existing.get(base) }
    }
    return { ...item, name: reserveName(base) }
  })
}

export type ImportReportItem = ImportItem & { iconId?: string }

export function applyImport(project: Project, plan: ImportItem[]) {
  const available = availableCodepoints(project.codepoints)
  const codepoints = { ...project.codepoints }
  const icons = [...project.icons]
  const report: ImportReportItem[] = []
  for (const item of plan) {
    if ('error' in item) {
      report.push(item)
      continue
    }
    if (item.replaceIndex !== undefined) {
      const icon = icons[item.replaceIndex]
      icons[item.replaceIndex] = changeIcon(icon, { svg: item.svg })
      report.push({ ...item, iconId: icon.id })
      continue
    }
    const { value: codepoint } = available.next()
    if (codepoint === undefined) return
    const id = crypto.randomUUID()
    report.push({ ...item, iconId: id })
    codepoints[codepoint] = id
    icons.push({ id, name: item.name, svg: item.svg, codepoint, markSetIds: [], tags: [], note: '' })
  }
  return { project: { ...project, icons, codepoints }, report }
}

export function importIcons(project: Project, inputs: Pick<Icon, 'name' | 'svg'>[]) {
  const plan = planImport(project.icons, inputs.map(({ name, svg }) => ({ name, svg, source: name })))
  return applyImport(project, plan)?.project
}
