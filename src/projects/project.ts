import type { ProjectHistory } from './history'

export interface Icon {
  id: string
  name: string
  svg: string
  codepoint: number
  marked?: boolean
}

// 图形版本仅用于本页候选的复核。历史保留图标对象，另行换回相同 SVG 也会得到新版本。
const versions = new WeakMap<Icon, Icon>()

export function graphicVersion(icon: Icon) {
  return versions.get(icon) ?? icon
}

export function changeIcon(icon: Icon, change: Pick<Icon, 'name'> | Pick<Icon, 'marked'> | Pick<Icon, 'svg'>) {
  const next = { ...icon, ...change }
  if (!('svg' in change)) versions.set(next, graphicVersion(icon))
  return next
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
    codepoints: {},
  }
}

export function projectUrl(project: Project) {
  return `./#project=${encodeURIComponent(project.id)}`
}
