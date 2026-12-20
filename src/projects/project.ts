export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  revision: number
  icons: { id: string; name: string; svg: string; codepoint: number }[]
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
  }
}

export function projectUrl(project: Project) {
  return `?project=${encodeURIComponent(project.id)}`
}
