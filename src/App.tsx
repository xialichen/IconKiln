import { useEffect, useRef, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { Workbench, WorkbenchHeader, type SaveState } from './Workbench'
import { ModelSession, ModelSettings } from './model/ModelSettings'
import { ProjectList } from './projects/ProjectList'
import { BackupButton } from './projects/BackupButton'
import { recordEdit } from './projects/history'
import { projectUrl, type Project } from './projects/project'
import { checkRevision, ProjectConflict, saveProject } from './projects/save'
import { DatabaseUpgrade, enter, type Destination } from './projects/storage'

const warning = {
  conflict: '版本冲突，另一个标签页已修改此项目。加载最新版会丢弃本页改动，建议先下载备份。',
  deleted: '另一个标签页已删除此项目。请先下载备份，再从项目列表恢复为独立项目。',
}

export function App() {
  const [view, setView] = useState<Destination | null>(null)
  const [save, setSave] = useState<SaveState>('pending')
  const [upgrade, setUpgrade] = useState<string>()
  const queue = useRef<Promise<Project> | null>(null)
  useEffect(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get('project')
      ?? new URLSearchParams(location.search).get('project')
    enter(id, project => setView({ page: 'workbench', project })).then(destination => {
      if (destination.page === 'workbench') {
        queue.current = Promise.resolve(destination.project)
        history.replaceState(null, '', projectUrl(destination.project))
      }
      setView(destination)
      setSave('saved')
    }).catch(failed)
  }, [])

  function failed(error: unknown) {
    if (error instanceof ProjectConflict || error instanceof DatabaseUpgrade) {
      queue.current = null
      if (error instanceof DatabaseUpgrade) setUpgrade(error.message)
      setSave(error instanceof ProjectConflict ? error.reason : 'outdated')
    } else setSave('failed')
  }

  useEffect(() => {
    function resume(event: PageTransitionEvent) {
      const pending = queue.current
      if (!event.persisted || !pending) return
      pending.then(current => checkRevision(current)).catch(error => {
        if (pending === queue.current) failed(error)
      })
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [])

  useEffect(() => {
    if (view?.page !== 'workbench' || save === 'saved') return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [view?.page, save])

  function edit(next: Project) {
    if (!queue.current || view?.page !== 'workbench') return
    const project = recordEdit(view.project, next)
    setView({ page: 'workbench', project })
    setSave('pending')
    const pending = queue.current.then(previous => saveProject({ ...project, revision: previous.revision }))
    queue.current = pending
    pending.then(saved => {
      if (pending !== queue.current) return
      setView({ page: 'workbench', project: saved })
      setSave('saved')
    }, error => {
      if (pending === queue.current) failed(error)
    })
  }

  const content = (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/kiln.svg" alt="" width={32} height={32} />
          图铸 <span>IconKiln</span>
        </div>
        {view?.page === 'workbench' && <WorkbenchHeader project={view.project} save={save} />}
        {view?.page === 'workbench' && <ModelSettings />}
      </header>

      {view?.page === 'workbench' && (save === 'conflict' || save === 'deleted' || save === 'outdated') && (
        <aside className="save-warning">
          <p role="alert">{save === 'outdated' ? upgrade : warning[save]}</p>
          <BackupButton project={view.project} />
          {save === 'conflict' && <button onClick={() => location.reload()}>加载最新版</button>}
        </aside>
      )}
      {!view && upgrade && <main role="alert">{upgrade}<button onClick={() => location.reload()}>重试</button></main>}
      {!view && !upgrade && (save === 'failed'
        ? <main role="alert">无法读取本机项目。请检查浏览器的存储权限。<a href="">重新读取</a></main>
        : <main role="status">正在读取本机项目…</main>
      )}
      {view?.page === 'workbench' && <Workbench project={view.project} onEdit={queue.current ? edit : undefined} />}
      {view?.page === 'list' && <ProjectList projects={view.projects} />}

      <footer>
        <HardDrive size={16} aria-hidden="true" />
        项目仅保存在当前浏览器。清除站点数据会丢失本机项目。
        <a href="/THIRD-PARTY.txt" target="_blank" rel="noreferrer">第三方许可</a>
      </footer>
    </div>
  )
  return view?.page === 'workbench' ? <ModelSession key={view.project.id} projectId={view.project.id}>{content}</ModelSession> : content
}
