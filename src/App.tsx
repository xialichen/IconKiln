import { useEffect, useRef, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { Workbench, WorkbenchHeader, type SaveState } from './Workbench'
import { ModelSession, ModelSettings } from './model/ModelSettings'
import { ProjectList } from './projects/ProjectList'
import { recordEdit } from './projects/history'
import { projectUrl, type Project } from './projects/project'
import { saveProject } from './projects/save'
import { enter, type Destination } from './projects/storage'

export function App() {
  const [view, setView] = useState<Destination | null>(null)
  const [save, setSave] = useState<SaveState>('pending')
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
    }).catch(() => setSave('failed'))
  }, [])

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
    }, () => setSave('failed'))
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

      {!view && (save === 'failed'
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
