import { useEffect, useState } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, Folders, LoaderCircle, Sparkles } from 'lucide-react'
import { importIcons } from './library/addIcon'
import { AiInstructionsDialog } from './model/AiInstructions'
import { CandidatePanel } from './model/CandidatePanel'
import { useCandidateWorkspace } from './model/useCandidateWorkspace'
import type { SourceSession } from './library/SourceEditor'
import { Library } from './library/Library'
import { graphicVersion, updateIcon, colorOf, type Icon, type Project } from './projects/project'

export function Workbench({ project, onEdit, refreshCandidates, sourceSession }: {
  sourceSession: SourceSession
  project: Project
  onEdit?: (next: Project, previous?: Project) => void
  refreshCandidates: () => Promise<Project | undefined>
}) {
  const [selected, setSelected] = useState(() => new Set<string>())
  const workspace = useCandidateWorkspace()
  const [editingInstructions, setEditingInstructions] = useState(false)
  useEffect(() => {
    const leave = () => {
      setEditingInstructions(false)
      setSelected(new Set())
    }
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [])

  // 撤销入库、切换历史分支或载入新版时，离开图标库的身份也离开选区。
  useEffect(() => {
    setSelected(ids => {
      if (!ids.size) return ids
      const kept = project.icons.filter(icon => ids.has(icon.id))
      return kept.length === ids.size ? ids : new Set(kept.map(icon => icon.id))
    })
  }, [project.icons])

  function selectTarget(target: Icon) {
    setSelected(new Set([target.id]))
  }

  const current = selected.size === 1 ? project.icons.find(icon => selected.has(icon.id)) : undefined
  const active = workspace.active
  const generation = (
    <>
      <button className="lib-action generation" onClick={workspace.generate}>
        <Sparkles size={16} aria-hidden />生成图标
      </button>
      {workspace.hidden && active !== undefined && (
        <button className="lib-action" onClick={() => workspace.show(active)}>查看候选</button>
      )}
    </>
  )
  const sessions = workspace.generation === undefined ? workspace.edits : [{ id: workspace.generation }, ...workspace.edits]
  return (
    <main className="workbench">
      <Library project={project} sourceSession={sourceSession} onEdit={onEdit}
        selected={selected} setSelected={setSelected} generation={generation}
        comparing={workspace.open} onHideCandidates={workspace.hide} onModify={icon => workspace.edit(icon, icon)}>
        {locate => sessions.map(({ id }) => (
          <CandidatePanel key={id} id={id} workspace={workspace} selectedIcon={current}
            icons={project.icons} refresh={refreshCandidates}
            aiInstructions={project.aiInstructions} onOpenInstructions={() => setEditingInstructions(true)}
            onReturn={target => { locate(target.id); workspace.hide() }}
            onReplace={onEdit && (async (target, svg) => {
              const latest = await refreshCandidates()
              if (!latest) return
              const current = latest.icons.find(icon => icon.id === target.id)
              if (!current || current.name !== target.name || graphicVersion(current) !== graphicVersion(target)) return
              const next = updateIcon(latest, current, { svg })
              onEdit(next.project, latest)
              selectTarget(next.updated)
              return next.updated
            })}
            onAdopt={onEdit && (async (candidates, original) => {
              const latest = await refreshCandidates()
              if (!latest) return
              const current = original && (latest.icons.find(icon => icon.id === original.id) ?? original)
              const next = importIcons(latest, current ? [{ name: current.name, svg: candidates[0].svg }] : candidates)
              if (!next) return '项目的字体码位已耗尽，请在新项目中入库。'
              onEdit(next, latest)
              const added = next.icons.slice(latest.icons.length)
              setSelected(new Set(added.map(icon => icon.id)))
              return added
            })} />
        ))}
      </Library>
      {editingInstructions && (
        <AiInstructionsDialog instructions={project.aiInstructions} onClose={() => setEditingInstructions(false)}
          onSave={onEdit && (aiInstructions => onEdit({ ...project, aiInstructions }))} />
      )}
    </main>
  )
}

export type SaveState = 'pending' | 'saved' | 'failed' | 'conflict' | 'deleted' | 'outdated' | 'temporary'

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
        {save === 'temporary' && <><CircleAlert size={16} aria-hidden />临时模式 · 仅在本页</>}
        {(save === 'conflict' || save === 'deleted' || save === 'outdated') &&
          <><CircleAlert size={16} aria-hidden />已暂停保存</>}
      </span>
    </>
  )
}
