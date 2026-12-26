import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Columns2, CopyPlus, Plus, RefreshCw } from 'lucide-react'
import type { Icon } from '../projects/project'
import { svgImage } from '../svg/check'
import { PreviewSizes, type Results } from './CandidateGallery'
import type { Candidate } from './generate'
import type { CandidateWorkspace, EditSession } from './useCandidateWorkspace'

interface CanvasProps extends Results {
  workspace: CandidateWorkspace
  session: EditSession
  target?: Icon
  applied?: Candidate
  numbers: ReadonlyMap<Candidate, number>
  onReplace?: () => void
}

function EditRail({ workspace, session }: { workspace: CandidateWorkspace; session: EditSession }) {
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (active.current) active.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [session.id])
  return <div className="edit-rail">
    <button title="生成新图标" aria-label="回到独立生成" onClick={workspace.generate}><Plus size={18} /></button>
    <div aria-label="修改记录" role="group">
      {workspace.edits.map((entry, i) => {
        const item = entry.preview ?? entry.base
        const name = entry.base.name + ' · ' + (i + 1)
        return <button key={entry.id} ref={entry === session ? active : null} title={name}
          aria-label={'修改记录 ' + name} aria-pressed={entry === session} onClick={() => workspace.show(entry.id)}>
          <img src={svgImage(item.svg)} alt="" width={24} height={24} />
        </button>
      }).reverse()}
    </div>
  </div>
}

export function ModificationCanvas({ workspace, session, target, rounds, numbers, preview, adopted, applied, adopt, retry, onReplace }: CanvasProps) {
  const [compare, setCompare] = useState(true)
  const [size, setSize] = useState(0)
  const { base, original } = session
  const current = preview ?? base
  const entry = rounds.find(round => round.candidates.includes(current))
  const left = target ?? base
  const label = target ? '库内当前图形' : original ? '原图快照' : '修改起点'
  const strip = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (strip.current && active.current) {
      strip.current.scrollLeft = active.current.offsetLeft - (strip.current.clientWidth - active.current.clientWidth) / 2
    }
  }, [current])

  function picture(item: Candidate, alt: string, caption: string) {
    return <div className="canvas-picture">
      <img src={svgImage(item.svg)} alt={alt + ' ' + item.name} width={size || 112} height={size || 112} />
      <small title={caption}>{caption}</small>
    </div>
  }

  return <div className="edit-area">
    <EditRail workspace={workspace} session={session} />
    <div className="edit-focus">
      <div className="candidate-row">
        <h3 title={entry?.input.prompt}>{entry?.input.prompt ?? '想怎样修改这枚图标？'}</h3>
        {entry && <button className="quiet" aria-label="再生成一批" title="按当时的起点和要求重新生成" disabled={!retry}
          onClick={() => retry?.(entry.input)}><RefreshCw size={13} />再生成</button>}
      </div>
      <div className="edit-canvas" data-fit={!size || undefined}>
        <div className="canvas-pair">
          {compare && preview && <>
            {picture(left, label, target ? '库内当前图形' : label)}
            <ArrowRight size={16} aria-hidden />
          </>}
          {preview ? picture(preview, '当前候选', '版本 ' + numbers.get(current)) :
            picture(base, target?.svg === base.svg ? label : '修改起点', (target ?? base).name)}
        </div>
        <div className="canvas-tools">
          <PreviewSizes size={size} onSize={setSize} large />
          {preview && <button aria-label="同尺寸对比" title="同尺寸对比" aria-pressed={compare}
            onClick={() => setCompare(!compare)}><Columns2 size={15} /></button>}
        </div>
      </div>
      {preview?.references && <small className="canvas-reference" title={preview.references}>参考图 · {preview.references}</small>}
      {numbers.size > 0 && <div className="version-strip" ref={strip}>
        <button aria-pressed={!preview} ref={!preview ? active : null} title="从最初的图形修改"
          onClick={() => workspace.preview(session.id)}><img src={svgImage(base.svg)} width={22} height={22} alt="" />原图</button>
        {rounds.map(({ input, candidates }, r) => (
          <div key={r} role="group" aria-label={input.prompt}>
            {candidates.map((item, i) => {
              const n = numbers.get(item)
              return <button key={i} aria-label={'预览候选 ' + item.name + ' · ' + n}
                title={input.prompt + ' · ' + item.name} ref={item === preview ? active : null}
                aria-pressed={item === preview} onClick={() => workspace.preview(session.id, item)}>
                <img src={svgImage(item.svg)} alt="" width={22} height={22} />
                {item === applied ? '当前版本' : adopted.has(item) ? '已入库' : '版本 ' + n}
              </button>
            })}
          </div>
        ))}
      </div>}
      {preview ? <div className="candidate-row edit-confirm">
        <button className="lib-action" disabled={!adopt || adopted.has(preview)} onClick={() => adopt?.([preview])}>
          <CopyPlus size={14} />{adopted.has(preview) ? '已入库' : original ? '另存为新图标' : '加入图标库'}
        </button>
        {target && <button className="lib-action primary" disabled={!onReplace || applied === preview}
          onClick={onReplace} title={'替换 ' + target.name}>
          <span>{applied === preview ? '当前版本' : '替换 ' + target.name}</span>
        </button>}
      </div> : <small className="edit-hint">{original ? '确认替换后才会更新图标库' : '修改生成结果，确认入库后才会新增图标'}</small>}
    </div>
  </div>
}
