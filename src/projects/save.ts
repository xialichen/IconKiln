import type { Project } from './project'
import { withProjects } from './storage'

export class ProjectConflict extends Error {
  constructor(readonly reason: 'conflict' | 'deleted' = 'conflict') {
    super(reason)
  }
}

// 返回缓存页面只核对版本，保存时核对与写入必须处于同一事务。
export async function checkRevision(current: Project, saved?: Project) {
  const conflict = await withProjects<ProjectConflict | null>(saved ? 'readwrite' : 'readonly', (store, finish) => {
    const request = store.get(current.id)
    request.onsuccess = () => {
      if (!request.result) return finish(new ProjectConflict('deleted'))
      if (request.result.revision !== current.revision) return finish(new ProjectConflict())
      if (saved) store.put(saved)
      finish(null)
    }
  })
  if (conflict) throw conflict
}

export async function saveProject(next: Project): Promise<Project> {
  const saved = { ...next, updatedAt: Date.now(), revision: next.revision + 1 }
  await checkRevision(next, saved)
  return saved
}
