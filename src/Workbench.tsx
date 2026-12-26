import { useEffect, useState } from 'react'
import { ChevronRight, CircleAlert, CircleCheck, Folders, LoaderCircle, Sparkles } from 'lucide-react'
import { importIcons } from './library/addIcon'
import { AiInstructionsDialog } from './model/AiInstructions'
import { CandidatePanel } from './model/CandidatePanel'
import type { SourceSession } from './library/SourceEditor'
import { Library } from './library/Library'
import { graphicVersion, updateIcon, colorOf, type Icon, type Project } from './projects/project'

interface CandidateGroup {
  id: number
  original?: Icon
}

export function Workbench({ project, onEdit, refreshCandidates, sourceSession }: {
  sourceSession: SourceSession
  project: Project
  onEdit?: (next: Project, previous?: Project) => void
  refreshCandidates: () => Promise<Project | undefined>
}) {
  const [selected, setSelected] = useState(() => new Set<string>())
  const [groups, setGroups] = useState<CandidateGroup[]>([])
  const [active, setActive] = useState(0)
  const [hidden, setHidden] = useState(false)
  const [editingInstructions, setEditingInstructions] = useState(false)
  useEffect(() => {
    const leave = () => {
      setGroups([])
      setHidden(false)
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

  function begin(original?: Icon) {
    setGroups([...groups, { id: (groups.at(-1)?.id ?? 0) + 1, original }])
    setActive(groups.length)
    setHidden(false)
  }

  function clear() {
    setGroups(groups.filter((_, i) => i !== active))
    setActive(Math.max(0, active - 1))
  }

  function selectTarget(target: Icon) {
    setSelected(new Set([target.id]))
  }

  const generation = (hidden || !groups.some(group => !group.original)) && (
    <button className="lib-action generation" onClick={() => hidden ? setHidden(false) : begin()}>
      <Sparkles size={16} aria-hidden />{hidden ? '查看候选' : '生成图标'}
    </button>
  )
  const switchGroup = groups.length > 1 && (
    <select aria-label="切换候选组" value={active} onChange={event => setActive(Number(event.target.value))}>
      {groups.map(({ original, id }, i) => (
        <option key={id} value={i}>第 {id} 组 · {original
          ? project.icons.find(icon => icon.id === original.id)?.name ?? '已删除'
          : '生成图标'}</option>
      ))}
    </select>
  )
  return (
    <main className="workbench">
      <Library project={project} sourceSession={sourceSession} onEdit={onEdit}
        selected={selected} setSelected={setSelected} generation={generation}
        comparing={!hidden && groups.length > 0} onHideCandidates={() => setHidden(true)} onModify={begin}>
        {locate => groups.map(({ id, original }, index) => (
          <CandidatePanel key={id} icons={project.icons} original={original} refresh={refreshCandidates}
            aiInstructions={project.aiInstructions} onOpenInstructions={() => setEditingInstructions(true)}
            visibility={active !== index ? 'inactive' : hidden ? 'hidden' : 'open'}
            switchGroup={active === index ? switchGroup : null} onHide={() => setHidden(true)} onClear={clear}
            onReturn={target => { locate(target.id); setHidden(true) }}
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
            onAdopt={onEdit && (async candidates => {
              const latest = await refreshCandidates()
              if (!latest) return
              const current = original && latest.icons.find(icon => icon.id === original.id)
              const next = importIcons(latest, current ? [{ ...candidates[0], name: current.name }] : candidates)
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
