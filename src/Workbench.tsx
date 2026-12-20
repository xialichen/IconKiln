import { useEffect, useState } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, Folders, LoaderCircle, Sparkles } from 'lucide-react'
import { importIcons } from './library/addIcon'
import { CandidatePanel } from './model/CandidatePanel'
import { Library } from './library/Library'
import { colorOf, type Project } from './projects/project'

export function Workbench({ project, onEdit }: { project: Project; onEdit?: (next: Project) => void }) {
  const [currentId, setCurrentId] = useState<string>()
  const [selected, setSelected] = useState(() => new Set<string>())
  const [panel, setPanel] = useState<'open' | 'hidden'>()
  useEffect(() => {
    const leave = () => {
      setPanel(undefined)
      setSelected(new Set())
    }
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [])
  const generation = panel !== 'open' && (
    <button className="lib-action generation" onClick={() => setPanel('open')}>
      <Sparkles size={16} aria-hidden />{panel === 'hidden' ? '查看候选' : '生成图标'}
    </button>
  )
  return (
    <main className="workbench">
      <Library project={project} onEdit={onEdit} currentId={currentId} setCurrentId={setCurrentId}
        selected={selected} setSelected={setSelected} generation={generation} />
      {panel && (
        <CandidatePanel icons={project.icons} open={panel === 'open'} onHide={() => setPanel('hidden')} onClear={() => setPanel(undefined)}
          onAdopt={onEdit && (candidates => {
            const next = importIcons(project, candidates)
            if (!next) return '项目的字体码位已耗尽，请在新项目中入库。'
            onEdit(next)
            const added = next.icons.slice(project.icons.length)
            setCurrentId(added.at(-1)?.id)
            setSelected(new Set(added.map(icon => icon.id)))
            return added
          })} />
      )}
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
