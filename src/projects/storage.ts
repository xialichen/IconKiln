import { createProject, type Project } from './project'

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('iconkiln', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

// 读写事务成功以 complete 为准。单条请求成功后，整个事务仍有可能回滚。
export async function withProjects<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void) => void,
): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('projects', mode)
      let value: T
      transaction.oncomplete = () => resolve(value)
      transaction.onabort = () => reject(transaction.error)
      work(transaction.objectStore('projects'), result => { value = result })
    })
  } finally {
    db.close()
  }
}

export type Destination =
  | { page: 'workbench'; project: Project }
  | { page: 'list'; projects: Project[] }

export function enter(projectId: string | null, onCreating: (project: Project) => void): Promise<Destination> {
  return withProjects(projectId ? 'readonly' : 'readwrite', (store, finish) => {
    // 首次检查和创建共用事务。两个标签页同时首次访问也只会创建一个项目。
    function list() {
      const request = store.getAll()
      request.onsuccess = () => {
        const projects: Project[] = request.result
        if (!projectId && !projects.length) {
          const first = createProject('未命名项目')
          onCreating(first)
          store.add(first)
          finish({ page: 'workbench', project: first })
        } else {
          finish({ page: 'list', projects: projects.sort((a, b) => b.updatedAt - a.updatedAt) })
        }
      }
    }

    if (!projectId) return list()
    const request = store.get(projectId)
    request.onsuccess = () => {
      if (request.result) finish({ page: 'workbench', project: request.result })
      else list()
    }
  })
}
