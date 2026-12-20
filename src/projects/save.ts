import type { Project } from './project'
import { withProjects } from './storage'

export class ProjectConflict extends Error {}

export async function saveProject(next: Project): Promise<Project> {
  const saved = { ...next, updatedAt: Date.now(), revision: next.revision + 1 }
  const committed = await withProjects<boolean>('readwrite', (store, finish) => {
    const request = store.get(next.id)
    request.onsuccess = () => {
      if (request.result?.revision !== next.revision) return finish(false)
      store.put(saved)
      finish(true)
    }
  })
  if (!committed) throw new ProjectConflict('项目已被修改或删除')
  return saved
}
