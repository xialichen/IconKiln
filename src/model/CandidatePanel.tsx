import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { History, ImagePlus, PanelRightClose, Pencil, ScrollText, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { graphicVersion, type Icon } from '../projects/project'
import type { Candidate } from './generate'
import { useModel } from './ModelSettings'
import { CandidateComposer } from './CandidateComposer'
import { CandidateGallery, type Results } from './CandidateGallery'
import { ModificationCanvas } from './ModificationCanvas'
import { useGeneration } from './useGeneration'
import type { CandidateWorkspace } from './useCandidateWorkspace'
import './candidates.css'

interface CandidateProps {
  id: number
  workspace: CandidateWorkspace
  selectedIcon?: Icon
  icons: Icon[]
  aiInstructions?: string
  onOpenInstructions: () => void
  refresh: () => Promise<unknown>
  onReturn: (target: Icon) => void
  onReplace?: (target: Icon, svg: string) => Promise<Icon | undefined>
  onAdopt?: (candidates: Candidate[], original?: Icon) => Promise<Icon[] | string | undefined>
}

export function CandidatePanel({ id, workspace, selectedIcon, icons, aiInstructions, onOpenInstructions,
  refresh, onAdopt, onReplace, onReturn }: CandidateProps) {
  const { openDialog } = useModel()
  const clearTitle = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLElement>(null)
  const active = workspace.active === id
  const visible = active && !workspace.hidden
  useLayoutEffect(() => {
    if (visible && matchMedia('(max-width: 790px)').matches) panel.current?.scrollIntoView({ block: 'start' })
  }, [visible])
  const session = workspace.edits.find(entry => entry.id === id)
  const original = session?.original
  const target = original && icons.find(icon => icon.id === original.id)
  const [choice, setChoice] = useState<Candidate>()
  const preview = session ? session.preview : choice
  const { rounds, ready, busy, errors, setErrors, prompt, setPrompt, submit, stop } = useGeneration({
    active, icons, aiInstructions, capability: workspace.capability, refresh: original && refresh,
    onPreview: session ? candidate => workspace.preview(id, candidate) : setChoice,
  })
  const numbers = useMemo(() => {
    const indices = new Map<Candidate, number>()
    for (const round of rounds) {
      for (const item of round.candidates) indices.set(item, indices.size + 1)
    }
    return indices
  }, [rounds])
  const [versions, setVersions] = useState(() => new Map<string, Candidate>())
  const applied = target && versions.get(graphicVersion(target))
  const changed = original && target && graphicVersion(target) !== graphicVersion(original) && !applied
  const [selected, setSelected] = useState(() => new Set<Candidate>())
  const [checking, setChecking] = useState(false)
  // 撤销或切到其他分支时，按当前图标身份重算已入库状态。
  const [byId, setById] = useState(() => new Map<string, Candidate>())
  const adopted = useMemo(() => {
    const items = new Set<Candidate>()
    if (byId.size) for (const icon of icons) {
      const candidate = byId.get(icon.id)
      if (candidate) items.add(candidate)
    }
    return items
  }, [icons, byId])
  useEffect(() => {
    setSelected(previous => previous.size ? new Set([...previous].filter(item => !adopted.has(item))) : previous)
  }, [adopted])

  // 收起保留在途请求和草稿，切换创作对象才中止旧请求。隐藏面板不重复绘制候选。
  if (!visible) return null

  async function replace() {
    if (!target || !preview || changed || applied === preview || !onReplace || checking) return
    setChecking(true)
    try {
      const updated = await onReplace(target, preview.svg)
      if (updated) setVersions(previous => new Map(previous).set(graphicVersion(updated), preview))
    } finally {
      setChecking(false)
    }
  }

  async function adopt(batch: Candidate[]) {
    if (!batch.length || !onAdopt || checking) return false
    setChecking(true)
    try {
      const result = await onAdopt(batch, original)
      if (!result) return false
      if (typeof result === 'string') {
        setErrors(previous => [...previous, result])
        return false
      }
      const next = new Map(byId)
      result.forEach((icon, i) => next.set(icon.id, batch[i]))
      setById(next)
      return true
    } finally {
      setChecking(false)
    }
  }

  function resume() {
    if (session) return
    if (workspace.lastEdit !== undefined) workspace.show(workspace.lastEdit)
    else if (selectedIcon) workspace.edit(selectedIcon, selectedIcon)
    else if (choice) workspace.edit(choice)
  }

  const title = session ? '修改 ' + (target ?? session.base).name : 'AI 图标'
  // 选回原图时沿用最初的 SVG，名称跟随图标库的改名。
  const base = !original ? session?.base
    : target && !changed ? { name: target.name, svg: original.svg } : undefined
  const source = session && (preview ?? base)
  const results: Results = {
    rounds, preview, adopted, retry: ready && !busy ? input => submit(input, true) : undefined,
    adopt: onAdopt && !checking ? adopt : undefined,
  }
  const composer = <CandidateComposer
    prompt={prompt} onPrompt={setPrompt} editing={!!session} source={source}
    version={preview ? numbers.get(preview) ?? 0 : 0}
    capability={workspace.capability} onCapability={workspace.setCapability}
    ready={ready} busy={busy} onSend={() => submit({ prompt: prompt.trim(), source })} onStop={stop} onNew={workspace.generate} />

  return (
    <section ref={panel} className="candidate-panel" aria-label="候选区">
      <div className="candidate-row candidate-heading">
        <Sparkles size={18} aria-hidden />
        <h2 title={title}>{title}</h2>
        {original && <code className="count">U+{original.codepoint.toString(16).toUpperCase()}</code>}
        <button className="quiet" aria-label="发送记录" title="发送记录" aria-haspopup="dialog"
          onClick={() => openDialog('history')}><History size={16} /></button>
        <button className="quiet" aria-label="项目 AI 指令" title={'项目 AI 指令 · ' + (aiInstructions ? '自定义' : '默认')}
          aria-haspopup="dialog" onClick={onOpenInstructions}><ScrollText size={16} /></button>
        <button className="quiet" aria-label="连接模型" title="连接模型" aria-haspopup="dialog"
          onClick={() => openDialog('connection')}><SlidersHorizontal size={16} /></button>
        <button className="quiet" aria-label="清空候选" title={session ? '清空本次修改' : '清空生成记录'}
          onClick={() => dialog.current?.showModal()}><Trash2 size={16} /></button>
        <button className="quiet" aria-label="收起候选" title="收起侧栏，保留草稿与候选"
          onClick={workspace.hide}><PanelRightClose size={17} /></button>
      </div>
      <div className="candidate-modes" role="group" aria-label="创作模式">
        <button aria-pressed={!session} onClick={workspace.generate}><ImagePlus size={16} />生成新图标</button>
        <button aria-pressed={!!session} onClick={resume}
          title={workspace.lastEdit ? '返回上次修改' : '选择一枚图标或生成结果开始修改'}
          disabled={!workspace.lastEdit && !selectedIcon && !choice}><Pencil size={15} />修改图标</button>
      </div>
      {original && !target && <p role="status" className="candidate-warning">原图标已删除，候选只能另存，不会替换同名图标。</p>}
      {changed && <p role="status" className="candidate-warning">图形已在本次修改之外更改，候选只能另存。请从最新图标重新发起修改。</p>}
      {session && <ModificationCanvas {...results} workspace={workspace} session={session} target={target} numbers={numbers}
        applied={applied} onReplace={!checking && !changed && onReplace ? replace : undefined} />}
      {errors.length > 0 && <div role="alert">{errors.map((error, i) => <p key={i}>{error}</p>)}</div>}
      {composer}
      {!session && <CandidateGallery {...results} onPreview={setChoice} onEdit={candidate => workspace.edit(candidate)}
        selected={selected} onSelect={setSelected} busy={busy} />}
      <div className="candidate-row candidate-note">
        <small>未入库的候选仅在当前页面保留，刷新或离开后清空。</small>
        <button className="quiet" onClick={() => target ? onReturn(target) : workspace.hide()}
          title={target && '回到 ' + target.name}><span>{target ? '回到 ' + target.name : '回到图标库'}</span></button>
      </div>
      <dialog className="delete-icon" aria-labelledby={clearTitle} ref={dialog}>
        <h2 id={clearTitle}>清空候选？</h2>
        <p>{session ? '将清除这次修改的草稿和所有版本。' : '将清除生成记录、勾选和草稿。'}已入库的图标会保留。</p>
        {busy && <p>本次生成将停止，已发送的请求无法收回。</p>}
        <div className="import-actions">
          <button className="lib-action" onClick={() => dialog.current?.close()}>取消</button>
          <button className="lib-action danger" onClick={() => { stop(); workspace.clear() }}>确认清空</button>
        </div>
      </dialog>
    </section>
  )
}
