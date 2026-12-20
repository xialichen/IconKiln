export interface Icon {
  id: string
  name: string
  svg: string
  codepoint: number
}

export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  revision: number
  icons: Icon[]
  codepoints: Record<number, string>
}

export function createProject(name: string): Project {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    name,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    icons: [],
    codepoints: {},
  }
}

export function projectUrl(project: Project) {
  return `?project=${encodeURIComponent(project.id)}`
}
