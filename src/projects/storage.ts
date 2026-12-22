import { verifyDrawings } from './inspect'
import { BackupIssue, check } from './backupJson'
import { upgradeStoredV1 } from './upgradeV1'
import { restoreGraphicVersions } from './history'
import { createProject, type Project } from './project'

export class DatabaseUpgrade extends Error {
  constructor(message = '数据库升级，本页已停止写入。如有未保存的改动，请先下载备份，再打开新版图铸。') {
    super(message)
  }
}

let outdated = false

function interrupted(error: unknown) {
  const issue = error instanceof BackupIssue ? error.message : '无法完整迁移旧项目。'
  return new DatabaseUpgrade('数据库升级中断。' + issue + '已保留原有项目，请重试。')
}

type Connection = { db: IDBDatabase; firstVisit: boolean }

function openDatabase(verified?: ReadonlyMap<string, string>): Promise<Connection> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('iconkiln', 2)
    let firstVisit = false
    let upgrading = false
    let issue: unknown
    let collected: Map<string, string> | undefined
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new DatabaseUpgrade('数据库升级受阻。请先在旧页面下载项目备份，关闭旧页面后重试。'))
    }
    request.onupgradeneeded = event => {
      // 已提示重试的请求不能取消排队。拿到独占连接时撤回，交给用户主动发起的重试。
      if (blocked) return request.transaction!.abort()
      firstVisit = event.oldVersion === 0
      upgrading = !firstVisit
      if (firstVisit) request.result.createObjectStore('projects', { keyPath: 'id' })
      if (event.oldVersion === 1) {
        // 异步绘制不能放在升级事务中。第一次只收集图形，主动回滚后再检查。
        // 重新取得独占连接时重读全部项目，只提交已逐一验证过的 SVG。
        const pending = new Map<string, string>()
        const entries = request.transaction!.objectStore('projects').openCursor()
        entries.onsuccess = () => {
          const cursor = entries.result
          if (!cursor) {
            if (!verified) {
              collected = pending
              request.transaction!.abort()
            }
            return
          }
          try {
            const { project, drawings } = upgradeStoredV1(cursor.value)
            for (const [svg, where] of drawings) {
              if (!verified) pending.set(svg, '「' + project.name + '」' + where)
              else check(verified.has(svg), '检查期间旧项目的图形已改变。')
            }
            if (verified) cursor.update(project)
            cursor.continue()
          } catch (error) {
            issue = error
            request.transaction!.abort()
          }
        }
      }
    }
    request.onerror = () => {
      if (request.error?.name === 'VersionError') {
        outdated = true
        reject(new DatabaseUpgrade())
      } else if (collected && request.error?.name === 'AbortError') {
        verifyDrawings(collected).then(() => resolve(openDatabase(collected)), error => reject(interrupted(error)))
      } else if (upgrading) reject(interrupted(issue))
      else reject(request.error)
    }
    request.onsuccess = () => {
      if (blocked) request.result.close()
      else resolve({ db: request.result, firstVisit })
    }
  })
}

// 读写事务成功以 complete 为准。单条请求成功后，整个事务仍有可能回滚。
export async function withProjects<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void, firstVisit: boolean) => void,
): Promise<T> {
  if (outdated) throw new DatabaseUpgrade()
  const { db, firstVisit } = await openDatabase()
  try {
    if (outdated) throw new DatabaseUpgrade()
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('projects', mode)
      let value: T
      db.onversionchange = () => {
        outdated = true
        // close 等待活动事务结束。尽可能中止旧写入，随后由升级页取得独占连接。
        db.close()
        try { transaction.abort() } catch { /* 已开始提交 */ }
      }
      transaction.oncomplete = () => outdated ? reject(new DatabaseUpgrade()) : resolve(value)
      transaction.onabort = () => reject(outdated ? new DatabaseUpgrade() : transaction.error)
      work(transaction.objectStore('projects'), result => { value = result }, firstVisit)
    })
  } finally {
    db.close()
  }
}

export type Destination =
  | { page: 'workbench'; project: Project }
  | { page: 'list'; projects: Project[] }

export async function addProject(project: Project) {
  await withProjects<void>('readwrite', store => { store.add(project) })
  return project
}

// 确认框展示的名称、数量属于这一版，不能据此删除另一页刚保存的新版本。
export function deleteProject(project: Project) {
  return withProjects<boolean>('readwrite', (store, finish) => {
    const request = store.get(project.id)
    request.onsuccess = () => {
      if (request.result?.revision !== project.revision) return finish(false)
      store.delete(project.id)
      finish(true)
    }
  })
}

export function enter(projectId: string | null, onCreating: (project: Project) => void): Promise<Destination> {
  return withProjects(projectId ? 'readonly' : 'readwrite', (store, finish, firstVisit) => {
    // 只有首次建库才自动创建项目，用户主动删除最后一项时保留空列表。
    function list() {
      const request = store.getAll()
      request.onsuccess = () => {
        const projects: Project[] = request.result
        if (firstVisit && !projectId && !projects.length) {
          const first = createProject('未命名项目')
          onCreating(first)
          store.add(first)
          finish({ page: 'workbench', project: first })
        } else {
          finish({ page: 'list', projects })
        }
      }
    }

    if (!projectId) return list()
    const request = store.get(projectId)
    request.onsuccess = () => {
      if (request.result) finish({ page: 'workbench', project: restoreGraphicVersions(request.result) })
      else list()
    }
  })
}
