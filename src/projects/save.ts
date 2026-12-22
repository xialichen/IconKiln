import type { Project } from './project'
import { withProjects } from './storage'

export class ProjectConflict extends Error {
  constructor(readonly reason: 'conflict' | 'deleted' = 'conflict') {
    super(reason)
  }
}

export async function latestProject(id: string) {
  const project = await withProjects<Project | undefined>('readonly', (store, finish) => {
    const request = store.get(id)
    request.onsuccess = () => finish(request.result)
  })
  if (!project) throw new ProjectConflict('deleted')
  return project
}

export async function checkRevision(current: Project) {
  const latest = await latestProject(current.id)
  if (latest.revision !== current.revision) throw new ProjectConflict()
}

// 核对和写入共用同一事务。返回 undefined 表示改动不再适用，调用方仍可取回最新版。
export async function changeProject(id: string, change: (current: Project) => Project | undefined) {
  type Result = { project: Project; changed: boolean }
  const result = await withProjects<Result | undefined>('readwrite', (store, finish) => {
    const request = store.get(id)
    request.onsuccess = () => {
      const current: Project | undefined = request.result
      if (!current) return finish(undefined)
      const next = change(current)
      if (!next) return finish({ project: current, changed: false })
      const project = { ...next, updatedAt: Date.now(), revision: current.revision + 1 }
      store.put(project)
      finish({ project, changed: true })
    }
  })
  if (!result) throw new ProjectConflict('deleted')
  return result
}

export async function saveProject(next: Project): Promise<Project> {
  const result = await changeProject(next.id, current => current.revision === next.revision ? next : undefined)
  if (!result.changed) throw new ProjectConflict()
  return result.project
}
