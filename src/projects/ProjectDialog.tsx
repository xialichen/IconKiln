import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { AiInstructionsField } from '../model/AiInstructions'
import { customInstructions, defaultAiInstructions } from '../model/instructions'
import { clearProjectGrants } from '../model/grants'
import { colorOf, createProject, projectColors, projectUrl, type Project } from './project'
import { BackupButton } from './BackupButton'
import { ProjectConflict, saveProject } from './save'
import { addProject, DatabaseUpgrade, deleteProject } from './storage'

export type ProjectAction = { kind: 'create' } | { kind: 'edit' | 'delete'; project: Project }

const labels = {
  create: { title: '新建项目', submit: '创建项目' },
  edit: { title: '编辑项目', submit: '保存更改' },
  delete: { title: '删除项目？', submit: '确认删除' },
}

interface Props {
  action: ProjectAction
  onClose: () => void
  onSave: (project: Project) => void
  onDelete: (project: Project) => void
}

export function ProjectDialog({ action, onClose, onSave, onDelete }: Props) {
  const original = action.kind === 'create' ? undefined : action.project
  const deleting = action.kind === 'delete'
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(original?.name ?? '')
  const [color, setColor] = useState(colorOf(original))
  const [instructions, setInstructions] = useState(original?.aiInstructions ?? defaultAiInstructions)
  const [state, setState] = useState<'ready' | 'pending' | 'failed' | ProjectConflict | DatabaseUpgrade>('ready')
  const changes = { name: name.trim(), color: color.id, aiInstructions: customInstructions(instructions) }
  const busy = state === 'pending'
  const conflict = state instanceof Error
  const locked = busy || conflict
  const canSubmit = !locked && (deleting || !!name.trim())

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit() {
    if (!canSubmit) return
    setState('pending')
    try {
      if (action.kind === 'create') {
        const project = { ...createProject(changes.name, changes.color), aiInstructions: changes.aiInstructions }
        await addProject(project)
        location.assign(projectUrl(project))
        return
      }
      if (deleting) {
        if (!await deleteProject(action.project)) throw new ProjectConflict()
        clearProjectGrants(action.project.id)
        onDelete(action.project)
      } else {
        onSave(await saveProject({ ...action.project, ...changes }))
      }
      dialog.current?.close()
    } catch (error) {
      setState(error instanceof ProjectConflict || error instanceof DatabaseUpgrade ? error : 'failed')
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="project-title" onClose={onClose}
      onCancel={event => { if (busy) event.preventDefault() }}>
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        <h2 id="project-title">{labels[action.kind].title}</h2>
        {deleting ? (
          <p>
            将永久删除「<strong>{name}</strong>」（{action.project.icons.length} 枚图标）。<br />
            本机没有回收站，只能从已有的项目备份恢复。
          </p>
        ) : (
          <>
            <label>
              项目名称
              <input type="text" value={name} onChange={event => setName(event.target.value)}
                required disabled={locked} placeholder="例如，官网图标" />
            </label>
            <fieldset disabled={locked}>
              <legend>项目颜色 · {color.name}</legend>
              {projectColors.map(option => (
                <label key={option.id} className="project-swatch" title={option.name} style={{ color: option.hex }}>
                  <input type="radio" name="color" aria-label={option.name}
                    checked={color === option} onChange={() => setColor(option)} />
                  {color === option && <Check size={16} strokeWidth={3} aria-hidden="true" />}
                </label>
              ))}
            </fieldset>
            <details className="project-instructions">
              <summary>项目 AI 指令 <span>· {changes.aiInstructions ? '自定义' : '默认'}</span></summary>
              <AiInstructionsField value={instructions} onChange={setInstructions} disabled={locked} />
            </details>
          </>
        )}
        {conflict && <p role="alert">{state instanceof DatabaseUpgrade ? state.message
          : deleting ? '项目已被修改或删除，请刷新列表。'
          : '项目已被修改或删除。请先备份本页改动，再刷新列表。'}</p>}
        {conflict && action.kind === 'edit' && <BackupButton project={{ ...action.project, ...changes }} />}
        {state === 'failed' && <p role="alert">{deleting ? '删除失败' : '保存失败'}，请重试。</p>}
        <div className="project-actions">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
          {conflict ? (
            <button type="button" className="primary" onClick={() => location.reload()}>刷新列表</button>
          ) : (
            <button className={deleting ? 'danger' : 'primary'} disabled={!canSubmit}>
              {busy ? (deleting ? '删除中…' : '保存中…') : labels[action.kind].submit}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
