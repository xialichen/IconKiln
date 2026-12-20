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

export async function saveProject(next: Project): Promise<Project> {
  const saved = { ...next, updatedAt: Date.now(), revision: next.revision + 1 }
  // 核对与写入始终在同一事务中，不能依赖之前的只读检查。
  const conflict = await withProjects<ProjectConflict | null>('readwrite', (store, finish) => {
    const request = store.get(next.id)
    request.onsuccess = () => {
      if (!request.result) return finish(new ProjectConflict('deleted'))
      if (request.result.revision !== next.revision) return finish(new ProjectConflict())
      store.put(saved)
      finish(null)
    }
  })
  if (conflict) throw conflict
  return saved
}
