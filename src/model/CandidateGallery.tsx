import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ListChecks, Pencil, Plus, RefreshCw, Scan, WandSparkles } from 'lucide-react'
import { svgImage } from '../svg/check'
import type { Candidate, GenerationInput } from './generate'
import type { Round } from './useGeneration'

export function PreviewSizes({ size, onSize, large }: { size: number; onSize: (n: number) => void; large?: boolean }) {
  return <div className="candidate-sizes">
    {(large ? [16, 24, 48, 72, 112] : [16, 24, 48, 72]).map(n => (
      <button key={n} aria-label={n + ' px'} aria-pressed={size === n} onClick={() => onSize(n)}>{n}</button>
    ))}
    <small>px</small>
    {large && <button aria-label="适应画布" title="适应画布" aria-pressed={size === 0} onClick={() => onSize(0)}>
      <Scan size={14} />
    </button>}
  </div>
}

export interface Results {
  rounds: Round[]
  preview?: Candidate
  adopted: Set<Candidate>
  retry?: (input: GenerationInput) => void
  adopt?: (batch: Candidate[]) => Promise<boolean>
}

interface GalleryProps extends Results {
  onPreview: (candidate: Candidate) => void
  onEdit: (candidate: Candidate) => void
  selected: Set<Candidate>
  onSelect: (selection: Set<Candidate>) => void
  busy: boolean
}

export function CandidateGallery({ rounds, preview, onPreview, onEdit, selected, onSelect, adopted, retry, adopt, busy }: GalleryProps) {
  const [size, setSize] = useState(48)
  const [multiple, setMultiple] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const container = list.current
    const button = current.current
    if (!button || !container) return
    const bounds = container.getBoundingClientRect()
    const rect = button.getBoundingClientRect()
    if (rect.top < bounds.top + 32 || rect.bottom > bounds.bottom - 46) {
      container.scrollTop += rect.top - bounds.top - 36
    }
  }, [preview])

  function toggle(item: Candidate) {
    const next = new Set(selected)
    if (next.has(item)) next.delete(item)
    else next.add(item)
    onSelect(next)
  }

  if (!rounds.length) return <div className="generation-empty">
    <WandSparkles size={32} strokeWidth={1.6} aria-hidden />
    <h3>{busy ? '正在生成图标…' : '想画什么图标？'}</h3>
    <p>每次生成都从新描述开始。选中结果后可以修改或入库。</p>
  </div>

  return <>
    <div className="candidate-row gallery-heading">
      <h3>生成记录</h3>
      <PreviewSizes size={size} onSize={setSize} />
      <button className="quiet" aria-pressed={multiple} onClick={() => {
        if (multiple) onSelect(new Set())
        setMultiple(!multiple)
      }}><ListChecks size={15} />{multiple ? '取消多选' : '多选入库'}</button>
    </div>
    <div className="generation-list" ref={list}>
      {rounds.map(({ candidates, input }, r) => {
        const active = preview && candidates.includes(preview)
        return <section key={r} role="group" aria-label={input.prompt}>
          <div className="candidate-row result-heading">
            <strong title={input.prompt}>{input.prompt}</strong>
            {active && <button className="quiet" title="用这条描述重新生成" aria-label="再生成一批"
              disabled={!retry} onClick={() => retry?.(input)}><RefreshCw size={13} />再生成</button>}
          </div>
          <div className="generation-cards" data-multiple={multiple || undefined}>
            {candidates.map((item, i) => {
              const saved = adopted.has(item)
              const chosen = selected.has(item)
              return <div key={i} className="generation-card">
                <button aria-label={'预览候选 ' + item.name + ' · ' + (i + 1)} aria-pressed={multiple ? chosen : item === preview}
                  ref={item === preview ? current : null} title={item.name}
                  onClick={() => multiple && !saved ? toggle(item) : onPreview(item)}>
                  <img src={svgImage(item.svg)} width={size} height={size} alt={item === preview ? '当前候选 ' + item.name : ''} />
                  {saved && <small>已入库</small>}
                </button>
                <input type="checkbox" checked={chosen} disabled={saved}
                  aria-label={'勾选候选 ' + item.name + ' · ' + (i + 1)} onChange={() => toggle(item)} />
              </div>
            })}
          </div>
          {active && !multiple && <div className="candidate-row gallery-actions">
            <span title={preview.references || preview.name}>{preview.references ? '参考图 · ' + preview.references : preview.name}</span>
            <button className="outlined" aria-label="继续修改" onClick={() => onEdit(preview)} disabled={busy}><Pencil size={13} />修改</button>
            <button className="outlined add-one" disabled={!adopt || adopted.has(preview)} onClick={() => adopt?.([preview])}>
              {adopted.has(preview) ? <><Check size={14} />已添加</> : <><Plus size={14} />入库</>}
            </button>
          </div>}
        </section>
      }).reverse()}
    </div>
    {(multiple || selected.size > 0) && <div className="candidate-row gallery-confirm">
      <button className="quiet" onClick={() => { onSelect(new Set()); setMultiple(false) }}>取消选择</button>
      <button className="lib-action primary" disabled={!selected.size || !adopt}
        onClick={async () => {
          if (await adopt?.([...selected])) setMultiple(false)
        }}><Plus size={15} />加入图标库（{selected.size}）</button>
    </div>}
  </>
}
