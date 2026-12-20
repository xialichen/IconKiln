import { ChevronRight, CircleAlert, CircleCheck, Folders, LoaderCircle } from 'lucide-react'
import { Library } from './library/Library'
import { colorOf, type Project } from './projects/project'

export function Workbench({ project, onEdit }: { project: Project; onEdit?: (next: Project) => void }) {
  return (
    <main className="workbench">
      <Library project={project} onEdit={onEdit} />
    </main>
  )
}

export type SaveState = 'pending' | 'saved' | 'failed'

export function WorkbenchHeader({ project, save }: { project: Project; save: SaveState }) {
  const color = colorOf(project)
  return (
    <>
      <a className="back" href="./"><Folders size={17} aria-hidden="true" />项目列表</a>
      <ChevronRight className="separator" size={16} aria-hidden="true" />
      <span className="project-dot" role="img" aria-label={color.name} style={{ background: color.hex }} />
      <h1 className="project-name" title={project.name}>{project.name}</h1>
      <span role={save === 'failed' ? 'alert' : 'status'} className={`save ${save}`}>
        {save === 'pending' && <><LoaderCircle size={16} aria-hidden="true" />保存中…</>}
        {save === 'saved' && <><CircleCheck size={16} aria-hidden="true" />已保存到本机</>}
        {save === 'failed' && <><CircleAlert size={16} aria-hidden="true" />保存失败，请保留此页</>}
      </span>
    </>
  )
}
