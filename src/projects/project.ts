import type { ProjectHistory } from './history'

export interface Icon {
  id: string
  name: string
  svg: string
  codepoint: number
  markSetIds: string[]
  tags: string[]
  note: string
  graphicId?: string
}

// 首次入库沿用图标身份。改名和整理不改变图形，另行换回相同 SVG 也会得到新版本。
export function graphicVersion(icon: Icon) {
  return icon.graphicId ?? icon.id
}

export function isMarked(icon: Icon, markSetId: string) {
  return icon.markSetIds.includes(markSetId)
}

export interface MarkSet {
  id: string
  name: string
}

export const defaultMarkSet: MarkSet = { id: 'default', name: '默认标记集' }

export type IconChange = Pick<Icon, 'name'> | Pick<Icon, 'svg'> | Pick<Icon, 'markSetIds'> |
  Pick<Icon, 'tags'> | Pick<Icon, 'note'>

export function changeIcon(icon: Icon, change: IconChange) {
  return 'svg' in change ? { ...icon, ...change, graphicId: crypto.randomUUID() } : { ...icon, ...change }
}

export function updateIcon(project: Project, target: Icon, change: IconChange) {
  const updated = changeIcon(target, change)
  const icons = project.icons.map(icon => icon === target ? updated : icon)
  return { project: { ...project, icons }, updated }
}

export const projectColors = [
  { id: 'orange', name: '橙色', hex: '#e74e14' },
  { id: 'gold', name: '金色', hex: '#c2890e' },
  { id: 'green', name: '绿色', hex: '#18855e' },
  { id: 'blue', name: '蓝色', hex: '#3671cf' },
  { id: 'purple', name: '紫色', hex: '#8458c9' },
  { id: 'rose', name: '玫红色', hex: '#cd4976' },
] as const

type ProjectColor = typeof projectColors[number]['id']

export interface ExportSettings {
  scope: 'all' | 'selected' | 'marked' | 'unmarked'
  prefix: string
  suffix: string
  codepointSuffix: boolean
  perIconClass?: boolean
}

export const defaultExportSettings: ExportSettings = {
  scope: 'all', prefix: '', suffix: '', codepointSuffix: false,
}

export interface Project {
  id: string
  sourceId?: string
  name: string
  color: ProjectColor
  createdAt: number
  updatedAt: number
  revision: number
  icons: Icon[]
  markSets: MarkSet[]
  activeMarkSetId: string
  aiInstructions?: string
  exportSettings?: ExportSettings
  codepoints: Record<number, string>
  history?: ProjectHistory
}

// 早期保存在浏览器里的项目没有标色，沿用原来的橙色文件夹。
export function colorOf(project?: Project) {
  return projectColors.find(color => color.id === project?.color) ?? projectColors[0]
}

export function createProject(name: string, color: ProjectColor = 'orange'): Project {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    name,
    color,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    icons: [],
    markSets: [defaultMarkSet],
    activeMarkSetId: defaultMarkSet.id,
    codepoints: {},
  }
}

export function projectUrl(project: Project) {
  return `./#project=${encodeURIComponent(project.id)}`
}
