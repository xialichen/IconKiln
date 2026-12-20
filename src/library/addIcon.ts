import type { Project } from '../projects/project'

// 从首枚图标的 U+F001 起步，先用完基本平面的私用区，再使用两个补充私用区。
const privateUse = [[0xf001, 0xf8ff], [0xe000, 0xf000], [0xf0000, 0xffffd], [0x100000, 0x10fffd]]

function nextCodepoint(codepoints: Project['codepoints']) {
  for (const [first, last] of privateUse) {
    for (let cp = first; cp <= last; cp++) if (!(cp in codepoints)) return cp
  }
}

export function addIcon(project: Project, name: string, svg: string): Project | undefined {
  const codepoint = nextCodepoint(project.codepoints)
  if (codepoint === undefined) return
  const names = new Set(project.icons.map(icon => icon.name))
  const base = name
  for (let suffix = 1; names.has(name); suffix++) name = base + suffix
  const id = crypto.randomUUID()
  const codepoints = { ...project.codepoints, [codepoint]: id }
  return { ...project, codepoints, icons: [...project.icons, { id, name, svg, codepoint }] }
}
