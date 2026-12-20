import { useEffect, useRef, useState } from 'react'
import { LockKeyhole, Minus, Plus, Sparkles, Square, WandSparkles, X } from 'lucide-react'
import { svgImage } from '../svg/check'
import { generate, type Candidate } from './generate'
import { useModel } from './ModelSettings'
import './candidates.css'

function Preview({ candidate }: { candidate: Candidate }) {
  const [size, setSize] = useState(48)
  return (
    <div className="candidate-preview">
      <div className="candidate-row">
        <strong title={candidate.name}>{candidate.name}</strong>
        <div className="candidate-sizes">
          {[16, 24, 48, 72].map(n => (
            <button key={n} aria-label={n + ' px'} aria-pressed={size === n} onClick={() => setSize(n)}>{n}</button>
          ))}
        </div>
        <span>px</span>
      </div>
      <div className="candidate-board">
        <img src={svgImage(candidate.svg)} alt={'当前候选 ' + candidate.name} width={size} height={size} />
      </div>
    </div>
  )
}

interface CandidateProps {
  open: boolean
  onHide: () => void
  onClear: () => void
  onAdopt?: (candidate: Candidate) => string | void
}

export function CandidatePanel({ open, onHide, onClear, onAdopt }: CandidateProps) {
  const { connection, key, signal, dialog: settings } = useModel()
  const dialog = useRef<HTMLDialogElement>(null)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])
  const [prompt, setPrompt] = useState('')
  const [useTools, setUseTools] = useState(true)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number>()
  const [adopted, setAdopted] = useState<number[]>([])
  const ready = connection?.model && key.trim()

  function adopt() {
    if (selected === undefined || !onAdopt) return
    const error = onAdopt(candidates[selected])
    if (error) return setErrors(previous => [...previous, error])
    setAdopted(previous => [...previous, selected])
    setSelected(undefined)
  }

  async function submit() {
    if (!connection || !ready || !prompt.trim() || busy) return
    setBusy(true)
    setErrors([])
    const controller = new AbortController()
    task.current = controller
    const request = AbortSignal.any([signal, controller.signal])
    const timer = setTimeout(() => controller.abort('timeout'), 120_000)
    function report(message: string) {
      const reason = signal.aborted ? '模型连接或密钥已更改，' : ''
      setErrors(previous => [...previous, reason + message])
    }
    try {
      await generate({
        connection, useTools, key: key.trim(), prompt: prompt.trim(), signal: request, report,
        deliver: candidate => setCandidates(previous => [...previous, candidate]),
      })
    } catch {
      if (request.reason === 'timeout') report('本机处理超时，后续请求未发送。请减少本次生成数量后重试。')
      else if (request.aborted) report('已停止生成，后续请求未发送。已发出的请求无法收回。')
      else report('无法处理候选，请调整需求后重试。')
    } finally {
      task.current = null
      clearTimeout(timer)
      setBusy(false)
    }
  }

  return (
    <section className="candidate-panel" aria-label="候选区" hidden={!open}>
      <div className="candidate-row candidate-heading">
        <Sparkles size={19} aria-hidden />
        <h2>生成图标</h2>
        <button className="candidate-plain" aria-label="收起候选" title="收起候选" onClick={onHide}>
          <Minus size={18} aria-hidden />
        </button>
        <button className="candidate-plain" aria-label="清空候选" title="清空候选" onClick={() => dialog.current?.showModal()}>
          <X size={18} aria-hidden />
        </button>
      </div>
      {candidates.length ? (
        <>
          <Preview candidate={candidates[index]} />
          <div className="candidate-cards" aria-live="polite">
            {candidates.map((candidate, i) => (
              <div key={i} className="candidate-card">
                <button aria-pressed={index === i} aria-label={'预览候选 ' + candidate.name + ' · ' + (i + 1)} onClick={() => setIndex(i)}>
                  <small>{i + 1}</small>
                  <img src={svgImage(candidate.svg)} alt="" width={32} height={32} />
                  <span title={candidate.name}>{adopted.includes(i) ? '已入库' : candidate.name}</span>
                </button>
                <input type="checkbox" aria-label={'勾选候选 ' + candidate.name + ' · ' + (i + 1)} disabled={adopted.includes(i)}
                  checked={selected === i} onChange={event => setSelected(event.target.checked ? i : undefined)} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="candidate-board candidate-empty">
          <WandSparkles size={32} strokeWidth={1.5} aria-hidden />
          <h3>{busy ? '正在准备候选' : '想画什么图标？'}</h3>
          <p>预览和勾选不会改变图标库。</p>
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert">{errors.map((error, i) => <p key={i}>{error}</p>)}</div>
      )}
      <div className="candidate-compose">
        <textarea aria-label="图标需求" placeholder="描述图标，例如画一枚带烟囱的小屋" value={prompt}
          rows={2} onChange={event => setPrompt(event.target.value)} />
        <div className="candidate-row">
          <LockKeyhole size={13} aria-hidden /><span>仅本次任务</span>
          <select aria-label="模型能力" value={useTools ? 'tools' : 'text'} disabled={busy}
            onChange={event => setUseTools(event.target.value === 'tools')}>
            <option value="tools">工具与图片</option>
            <option value="text">仅文本</option>
          </select>
          {busy ? (
            <button className="lib-action" onClick={() => task.current?.abort()}>
              <Square size={13} fill="currentColor" aria-hidden />停止生成
            </button>
          ) : (
            <button className="lib-action primary" disabled={!ready || !prompt.trim()} onClick={submit}>
              <Sparkles size={15} aria-hidden />生成候选
            </button>
          )}
        </div>
      </div>
      <div className="candidate-recipient">
        {connection && <p>接收方　<bdi>{connection.model}</bdi> · <bdi>{connection.endpoint}</bdi></p>}
        {!ready ? (
          <div className="candidate-row">
            <span>{connection?.model ? '请填写本页密钥。' : '请先连接模型。'}</span>
            <button className="candidate-plain" onClick={() => settings.current?.showModal()}>配置连接</button>
          </div>
        ) : (
          <p>{useTools ? '模型可按需试画，可能产生多次调用费用。' : '不使用工具或图片，仅请求文本交稿。'}</p>
        )}
      </div>
      {candidates.length > 0 && (
        <button className="lib-action primary" disabled={selected === undefined || !onAdopt} onClick={adopt}>
          <Plus size={16} aria-hidden />加入图标库（{selected === undefined ? 0 : 1}）
        </button>
      )}
      <p className="candidate-note">未入库的候选仅在当前页面保留，刷新或离开项目后清空。</p>
      <dialog className="delete-icon" aria-labelledby="clear-title" ref={dialog}>
        <h2 id="clear-title">清空候选？</h2>
        <p>将清除本页候选和需求。已入库的图标会保留。</p>
        {busy && <p>本次生成将停止，已发送的请求无法收回。</p>}
        <div className="import-actions">
          <button className="lib-action" onClick={() => dialog.current?.close()}>取消</button>
          <button className="lib-action danger" onClick={() => { task.current?.abort(); onClear() }}>确认清空</button>
        </div>
      </dialog>
    </section>
  )
}
