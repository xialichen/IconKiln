import type { Project } from '../projects/project'

export function addIcon(project: Project, name: string, svg: string): Project {
  const codepoints = { ...project.codepoints }
  let codepoint = 0xf001
  while (codepoint in codepoints) codepoint++
  const names = new Set(project.icons.map(icon => icon.name))
  const base = name
  for (let suffix = 1; names.has(name); suffix++) name = base + suffix
  const id = crypto.randomUUID()
  codepoints[codepoint] = id
  return { ...project, codepoints, icons: [...project.icons, { id, name, svg, codepoint }] }
}
