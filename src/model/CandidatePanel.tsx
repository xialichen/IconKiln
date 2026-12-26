import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LockKeyhole, Minus, Plus, ScrollText, SlidersHorizontal, Sparkles, Square, WandSparkles, X } from 'lucide-react'
import { graphicVersion, type Icon } from '../projects/project'
import { svgImage } from '../svg/check'
import { generate, type Candidate, type Capability, type GenerationInput } from './generate'
import { referenceLookup } from './libraryTools'
import { useModel } from './ModelSettings'
import './candidates.css'

interface Round {
  input: GenerationInput
  candidates: Candidate[]
}

function Preview({ candidate, source, label }: { candidate: Candidate; source?: Candidate; label: string }) {
  const [size, setSize] = useState(48)
  function board(label: string, item: Candidate) {
    return (
      <div className="candidate-board">
        {source && <small>{label}</small>}
        <img src={svgImage(item.svg)} alt={label + ' ' + item.name} width={size} height={size} />
      </div>
    )
  }
  return (
    <div className="candidate-preview">
      <div className="candidate-row">
        <strong title={candidate.references || candidate.name}>
          {candidate.references ? '参考图 · ' + candidate.references : source ? '同尺寸比较' : candidate.name}
        </strong>
        <div className="candidate-sizes">
          {[16, 24, 48, 72].map(n => (
            <button key={n} aria-label={n + ' px'} aria-pressed={size === n} onClick={() => setSize(n)}>{n}</button>
          ))}
        </div>
        <span>px</span>
      </div>
      <div className="candidate-comparison">
        {source && board(label, source)}
        {board('当前候选', candidate)}
      </div>
    </div>
  )
}

interface CandidateProps {
  icons: Icon[]
  aiInstructions?: string
  onOpenInstructions: () => void
  refresh: () => Promise<unknown>
  original?: Icon
  switchGroup: ReactNode
  onReturn: (target: Icon) => void
  onReplace?: (target: Icon, svg: string) => Promise<Icon | undefined>
  visibility: 'open' | 'hidden' | 'inactive'
  onHide: () => void
  onClear: () => void
  onAdopt?: (candidates: Candidate[]) => Promise<Icon[] | string | undefined>
}

export function CandidatePanel({ icons, aiInstructions, onOpenInstructions, refresh, original, switchGroup,
  visibility, onHide, onClear, onAdopt, onReplace, onReturn }: CandidateProps) {
  const { connection, key, signal, dialog: settings, access, changeGrant, grantNotice, record } = useModel()
  const clearTitle = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const task = useRef<AbortController | null>(null)
  const library = useRef<ReturnType<typeof referenceLookup> | null>(null)
  useLayoutEffect(() => () => task.current?.abort(), [])
  useLayoutEffect(() => {
    if (visibility === 'inactive') task.current?.abort()
    else if (library.current && !library.current.update(icons)) task.current?.abort('changed')
  }, [visibility, icons])
  const [prompt, setPrompt] = useState('')
  const [editing, setEditing] = useState<Candidate>()
  const target = original && icons.find(icon => icon.id === original.id)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [capability, setCapability] = useState<Capability>('tools')
  const canRead = !!access && capability !== 'text'
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [rounds, setRounds] = useState<Round[]>([])
  const [shown, setShown] = useState({ round: 0, index: 0 })
  const round = rounds[shown.round]
  const preview = round?.candidates[shown.index]
  const [versions, setVersions] = useState(() => new Map<string, Candidate>())
  const applied = target && versions.get(graphicVersion(target))
  const changed = original && target && graphicVersion(target) !== graphicVersion(original) && !applied
  const canReplace = !!target && !changed && applied !== preview
  const source = editing ?? (changed ? undefined : target)
  const [selected, setSelected] = useState(() => new Set<Candidate>())
  // 同一候选可以在不同历史分支入库。仅按当前图标身份显示「已入库」。
  const [byId, setById] = useState(() => new Map<string, Candidate>())
  const adopted = useMemo(() => new Set(icons.map(icon => byId.get(icon.id))), [icons, byId])
  useEffect(() => {
    setSelected(previous => new Set([...previous].filter(item => !adopted.has(item))))
  }, [adopted])
  const currentCard = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    currentCard.current?.scrollIntoView({ block: 'nearest' })
  }, [shown])
  const ready = connection?.model && key.trim()
  // 仅打开连接设置时，收起后不留下空白候选组。
  const unused = !original && !switchGroup && !round && !prompt && !busy && !errors.length && capability === 'tools'

  function select(candidate: Candidate, checked: boolean) {
    const next = new Set(selected)
    if (checked) next.add(candidate)
    else next.delete(candidate)
    setSelected(next)
  }

  const [checking, setChecking] = useState(false)
  async function replace() {
    if (!target || !canReplace || !onReplace) return
    setChecking(true)
    const updated = await onReplace(target, preview.svg)
    setChecking(false)
    if (updated) setVersions(new Map(versions).set(graphicVersion(updated), preview))
  }

  async function adopt() {
    const batch = original ? [preview] : [...selected]
    if (!batch.length || !onAdopt) return
    setChecking(true)
    const result = await onAdopt(original ? [{ name: (target ?? original).name, svg: preview.svg }] : batch)
    setChecking(false)
    if (!result) return
    if (typeof result === 'string') return setErrors(previous => [...previous, result])
    const next = new Map(byId)
    result.forEach((icon, i) => next.set(icon.id, batch[i]))
    setById(next)
    setSelected(new Set())
  }

  async function submit(input: GenerationInput) {
    if (!connection || !ready || !input.prompt || busy) return
    setBusy(true)
    setErrors([])
    const controller = new AbortController()
    task.current = controller
    const request = AbortSignal.any([signal, controller.signal, ...(canRead ? [access.signal] : [])])
    function verify() {
      request.throwIfAborted()
      if (canRead) access.verify()
    }
    const timer = setTimeout(() => controller.abort('timeout'), 120_000)
    function report(message: string) {
      const reason = signal.aborted ? '模型连接或密钥已更改，'
        : request.reason === 'revoked' ? '查库授权已撤回，'
        : request.reason === 'changed' ? '参考图已发生变化，' : ''
      setErrors(previous => [...previous, reason + message])
    }
    // 第一枚通过检查后再切换到新一轮。后续交稿不打断正在查看的候选。
    const number = rounds.length
    let first = true
    function deliver(candidate: Candidate) {
      setRounds(previous => {
        const items = previous[number]?.candidates ?? []
        return [...previous.slice(0, number), { input, candidates: [...items, candidate] }]
      })
      if (first) {
        setShown({ round: number, index: 0 })
        setEditing(undefined)
      }
      first = false
    }
    try {
      if (canRead) library.current = referenceLookup(icons, key.trim(), capability === 'tools', verify)
      await generate({
        ...input, aiInstructions, connection, capability, lookup: library.current?.lookup, key: key.trim(),
        signal: request, verify, record, report, deliver, beforeDelivery: original && refresh,
      })
    } catch {
      if (request.reason === 'timeout') report('本机处理超时，后续请求未发送。请减少本次生成数量后重试。')
      else if (request.aborted) report('已停止生成，后续请求未发送。已发出的请求无法收回。')
      else report('无法处理候选，请调整需求后重试。')
    } finally {
      task.current = null
      library.current = null
      clearTimeout(timer)
      setBusy(false)
    }
  }

  return (
    <section className="candidate-panel" aria-label="候选区" hidden={visibility !== 'open'}>
      <div className="candidate-row candidate-heading">
        <Sparkles size={19} aria-hidden />
        <h2 title={(target ?? original)?.name}>{original ? '修改 ' + (target ?? original).name : '生成图标'}</h2>
        {original && <code className="count">U+{original.codepoint.toString(16).toUpperCase()}</code>}
        <button className="candidate-plain model-open" aria-haspopup="dialog" onClick={() => settings.current?.showModal()}>
          <SlidersHorizontal size={15} aria-hidden />连接模型
        </button>
        <button className="candidate-plain" aria-label="收起候选" title="收起候选" onClick={unused ? onClear : onHide}>
          <Minus size={18} aria-hidden />
        </button>
        <button className="candidate-plain" aria-label="清空候选" title="清空候选" onClick={() => dialog.current?.showModal()}>
          <X size={18} aria-hidden />
        </button>
      </div>
      {switchGroup}
      {original && !target && <p role="status" className="candidate-warning">原图标已删除，本组候选只能另存，不会替换同名图标。</p>}
      {changed && <p role="status" className="candidate-warning">图形已在本组之外更改，本组候选只能另存。请从最新图标重新发起修改。</p>}
      {round ? (
        <>
          <Preview candidate={preview} source={target ?? original ?? round.input.source}
            label={target ? '库内当前图形' : original ? '原图快照' : '修改起点'} />
          <div className="candidate-row candidate-actions">
            <select aria-label="查看轮次" value={shown.round}
              onChange={event => setShown({ round: Number(event.target.value), index: 0 })}>
              {rounds.map((_, i) => <option key={i} value={i}>第 {i + 1} 轮</option>)}
            </select>
            <button className="candidate-plain" disabled={!ready || busy || !!editing}
              onClick={() => submit(round.input)}>再生成一批</button>
            <button className="candidate-plain" disabled={busy || editing === preview} onClick={() => {
              setEditing(preview)
              textarea.current?.focus()
              textarea.current?.select()
            }}>继续修改</button>
          </div>
          <div className="candidate-rounds" aria-live="polite">
            {rounds.map(({ candidates, input: { prompt } }, r) => (
              <div key={r} role="group" aria-label={'第 ' + (r + 1) + ' 轮'}>
                <div className="candidate-row">第 {r + 1} 轮<strong title={prompt}>{prompt}</strong></div>
                <div className="candidate-cards">
                  {candidates.map((candidate, i) => {
                    const active = shown.round === r && shown.index === i
                    const added = adopted.has(candidate)
                    return (
                      <div key={i} className="candidate-card">
                        <button aria-pressed={active} aria-label={'预览候选 ' + candidate.name + ' · ' + (i + 1)}
                          ref={active ? currentCard : null} onClick={() => setShown({ round: r, index: i })}>
                          <small>{i + 1}</small>
                          <img src={svgImage(candidate.svg)} alt="" width={32} height={32} />
                          <span title={candidate.name} className={applied === candidate || added ? 'candidate-saved' : undefined}>
                            {applied === candidate ? '当前版本' : added ? '已入库' : candidate.name}
                          </span>
                        </button>
                        {!original && <input type="checkbox" aria-label={'勾选候选 ' + candidate.name + ' · ' + (i + 1)} disabled={added}
                          checked={selected.has(candidate)} onChange={event => select(candidate, event.target.checked)} />}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="candidate-board candidate-empty">
          {target ? <img src={svgImage(target.svg)} alt={'库内当前图形 ' + target.name} width={72} height={72} />
            : <WandSparkles size={32} strokeWidth={1.5} aria-hidden />}
          <h3>{busy ? '正在准备候选' : original ? '想怎样修改原图标？' : '想画什么图标？'}</h3>
          <p>{original ? '先比较候选，确认替换后才会更新图标库。' : '预览和勾选不会改变图标库。'}</p>
        </div>
      )}
      {errors.length > 0 && (
        <div role="alert">{errors.map((error, i) => <p key={i}>{error}</p>)}</div>
      )}
      <div className="candidate-compose">
        {source && (
          <div className="candidate-row candidate-source">
            <img src={svgImage(source.svg)} alt="" width={20} height={20} />
            <strong title={source.name}>将发送「{source.name}」的 SVG</strong>
            {editing && <button className="candidate-plain" disabled={busy} onClick={() => setEditing(undefined)}>取消修改</button>}
          </div>
        )}
        <textarea ref={textarea} aria-label="图标需求" placeholder={editing ? '描述要怎样修改这枚候选' : original ? '例如给屋顶加一根烟囱' : '描述图标，例如画一枚带烟囱的小屋'} value={prompt}
          rows={2} onChange={event => setPrompt(event.target.value)} />
        <div className="candidate-row">
          <LockKeyhole size={13} aria-hidden /><span>{canRead ? '允许查库' : '仅本次任务'}</span>
          <select aria-label="模型能力" value={capability} disabled={busy}
            onChange={event => setCapability(event.target.value as Capability)}>
            <option value="tools">工具与图片</option>
            <option value="source">工具与文本</option>
            <option value="text">仅文本</option>
          </select>
          {busy ? (
            <button className="lib-action" onClick={() => task.current?.abort()}>
              <Square size={13} fill="currentColor" aria-hidden />停止生成
            </button>
          ) : (
            <button className="lib-action primary" disabled={!ready || !prompt.trim() || (!!original && !source)}
              onClick={() => submit({ prompt: prompt.trim(), source })}>
              <Sparkles size={15} aria-hidden />生成候选
            </button>
          )}
        </div>
      </div>
      <div className="candidate-recipient">
        {connection && <p>接收方　<bdi>{connection.model}</bdi> · <bdi>{connection.endpoint}</bdi></p>}
        <div className="candidate-row candidate-permission">
          <button className="candidate-plain instructions-open" aria-haspopup="dialog" onClick={onOpenInstructions}>
            <ScrollText size={14} aria-hidden />项目 AI 指令<span>· {aiInstructions ? '自定义' : '默认'}</span>
          </button>
          {connection?.model && (
            <button className="candidate-plain" disabled={!access && busy} onClick={() => changeGrant(!access)}
              title={access ? '立即停止查库。已发送的资料无法收回。' : '可按需查看全库名称、图片和 SVG 源码。授权本身不会发送图标。'}>
              {access ? '撤回查库授权' : '允许按需查阅当前项目图标库'}
            </button>
          )}
          <button className="candidate-plain" onClick={() => settings.current?.showModal()}>发送记录</button>
        </div>
        {grantNotice && <p role="status">{grantNotice}</p>}
        {!ready ? (
          <p>{connection?.model ? '请填写本页密钥。' : '请先连接模型。'}</p>
        ) : (
          <p>{capability === 'text' ? '仅文本模式无法查库，不使用工具或图片。仍可修改指定 SVG。'
            : !canRead ? '未授权查库，模型不能自选参考图。多次调用可能额外计费。'
            : capability === 'source' ? '可参考图标名称和库内 SVG，不发送图片。可能产生多次调用费用。'
            : '可按需查看图标名称、图片和 SVG，可能产生多次调用费用。'}</p>
        )}
      </div>
      {round && (
        <div className="candidate-row candidate-confirm">
          {original ? (
            <>
              <button className="lib-action" disabled={checking || !onAdopt || adopted.has(preview)} onClick={adopt}>
                <Plus size={16} aria-hidden />{adopted.has(preview) ? '已另存' : '另存为新图标'}
              </button>
              {target && (
                <button className="lib-action primary" disabled={checking || !onReplace || !canReplace} onClick={replace}
                  title={applied === preview ? undefined : '替换 ' + target.name}>
                  <span>{applied === preview ? '当前版本' : '替换 ' + target.name}</span>
                </button>
              )}
            </>
          ) : (
            <button className="lib-action primary" disabled={checking || !selected.size || !onAdopt} onClick={adopt}>
              <Plus size={16} aria-hidden />加入图标库（{selected.size}）
            </button>
          )}
          <button className="candidate-plain" onClick={() => target ? onReturn(target) : onHide()}
            title={target && '回到 ' + target.name}>
            <span>{target ? '回到 ' + target.name : '回到图标库'}</span>
          </button>
        </div>
      )}
      <p className="candidate-note">未入库的候选仅在当前页面保留，刷新或离开项目后清空。</p>
      <dialog className="delete-icon" aria-labelledby={clearTitle} ref={dialog}>
        <h2 id={clearTitle}>清空候选？</h2>
        <p>将清除本组候选和需求。已入库的图标会保留。</p>
        {busy && <p>本次生成将停止，已发送的请求无法收回。</p>}
        <div className="import-actions">
          <button className="lib-action" onClick={() => dialog.current?.close()}>取消</button>
          <button className="lib-action danger" onClick={() => { task.current?.abort(); onClear() }}>确认清空</button>
        </div>
      </dialog>
    </section>
  )
}
