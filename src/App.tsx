import { useEffect, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { Workbench, WorkbenchHeader, type SaveState } from './Workbench'
import { ModelSettings } from './model/ModelSettings'
import { ProjectList } from './projects/ProjectList'
import { projectUrl } from './projects/project'
import { enter, type Destination } from './projects/storage'

export function App() {
  const [view, setView] = useState<Destination | null>(null)
  const [save, setSave] = useState<SaveState>('pending')
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('project')
    enter(id, project => setView({ page: 'workbench', project })).then(destination => {
      if (destination.page === 'workbench') {
        history.replaceState(null, '', projectUrl(destination.project))
      }
      setView(destination)
      setSave('saved')
    }).catch(() => setSave('failed'))
  }, [])

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/kiln.svg" alt="" width={32} height={32} />
          图铸 <span>IconKiln</span>
        </div>
        {view?.page === 'workbench' && <WorkbenchHeader project={view.project} save={save} />}
        {view?.page === 'workbench' && <ModelSettings key={view.project.id} />}
      </header>

      {!view && (save === 'failed'
        ? <main role="alert">无法读取本机项目。请检查浏览器的存储权限。<a href="">重新读取</a></main>
        : <main role="status">正在读取本机项目…</main>
      )}
      {view?.page === 'workbench' && <Workbench project={view.project} />}
      {view?.page === 'list' && <ProjectList projects={view.projects} />}

      <footer>
        <HardDrive size={16} aria-hidden="true" />
        项目仅保存在当前浏览器。清除站点数据会丢失本机项目。
      </footer>
    </div>
  )
}
