import { useLayoutEffect, useRef } from 'react'
import { ArrowUp, ChevronDown, LockKeyhole, Plus, Sparkles, Square } from 'lucide-react'
import type { Candidate, Capability } from './generate'
import { useModel } from './ModelSettings'
import { svgImage } from '../svg/check'

interface Props {
  prompt: string
  onPrompt: (prompt: string) => void
  editing: boolean
  source?: Candidate
  version: number
  capability: Capability
  onCapability: (value: Capability) => void
  ready: boolean
  busy: boolean
  onSend: () => void
  onStop: () => void
  onNew: () => void
}

export function CandidateComposer({ prompt, onPrompt, editing, source, version, capability, onCapability,
  busy, ready, onSend, onStop, onNew }: Props) {
  const { access, changeGrant, grantNotice, connection, openDialog } = useModel()
  const canRead = !!access && capability !== 'text'
  const enabled = ready && !!prompt.trim() && (!editing || !!source)
  const sendingHint = prompt ? '完成后可发送下一条' : '正在生成…'
  const suggestions = editing ? ['改成实心', '线条加粗', '更圆润'] : ['首页', '搜索', '用户头像']
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    // 触屏设备留给用户决定何时弹出软键盘。
    if (matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true })
  }, [])

  function send() {
    if (busy || !enabled) return
    onSend()
    field.current?.focus({ preventScroll: true })
  }

  return <div className="candidate-compose">
    <div className="candidate-input">
      <div className="candidate-row input-context">
        {editing ? <>
          {source && <span className="candidate-source" title={'将发送「' + source.name + '」的 SVG'}>
            <img src={svgImage(source.svg)} width={17} height={17} alt="" />
            <strong>基于 {source.name}</strong><small>{version ? '版本 ' + version : '原图'} · SVG</small>
          </span>}
          <button className="quiet" onClick={onNew}><Plus size={14} />新图标</button>
        </> : <><Sparkles size={14} />独立生成<small>不沿用上次的描述和结果</small></>}
      </div>
      <textarea ref={field} aria-label="图标需求" rows={2} value={prompt}
        placeholder={editing ? '想调整哪里？例如让线条更圆润' : '描述新图标，例如带烟囱的小屋'}
        onChange={event => onPrompt(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault()
            send()
          }
        }} />
      <div className="candidate-row input-controls">
        {!ready ? (
          <button className="quiet connect-hint" aria-label="打开模型配置" onClick={() => openDialog('connection')}>
            {connection?.model ? '请填写本页密钥' : '请先连接模型。'}
          </button>
        ) : prompt || busy ? (
          <small>{busy ? sendingHint : 'Shift + Enter 换行'}</small>
        ) : (
          <div className="candidate-examples">
            {suggestions.map(text => <button key={text} title={'填入示例 · ' + text} onClick={() => {
              onPrompt(text)
              field.current?.focus()
            }}>{text}</button>)}
          </div>
        )}
        {busy ? <button className="lib-action stop" onClick={onStop}><Square size={12} fill="currentColor" />停止生成</button>
          : <button className="lib-action primary" title="Enter 发送，Shift + Enter 换行"
            disabled={!enabled} onClick={send}><span>{editing ? '生成修改稿' : '生成候选'}</span><ArrowUp size={15} /></button>}
      </div>
    </div>
    {connection && <details className="candidate-recipient">
      <summary aria-label="模型与权限" title={connection.model + ' · ' + connection.endpoint}>
        <LockKeyhole size={12} /><span>{canRead ? '允许查库' : '仅本次任务'}</span>
        <bdi>{connection.model} · {new URL(connection.endpoint).host}</bdi><ChevronDown size={13} />
      </summary>
      <div className="candidate-row model-options">
        <select aria-label="模型能力" value={capability} disabled={busy}
          onChange={event => onCapability(event.target.value as Capability)}>
          <option value="tools">工具与图片</option>
          <option value="source">工具与文本</option>
          <option value="text">仅文本</option>
        </select>
        {connection.model && (capability !== 'text' || access) && <button className="quiet grant" disabled={!access && busy}
          aria-label={access ? '撤回查库授权' : '允许按需查阅当前项目图标库'}
          title={access ? '立即停止查库。已发送的资料无法收回。' : '允许此模型按需查看当前项目全部图标的名称、图形和 SVG，可能产生额外费用。'}
          onClick={() => changeGrant(!access)}>{access ? '撤回查库授权' : '允许按需查阅当前项目图标库'}</button>}
      </div>
      <p>接收方　<bdi>{connection.endpoint}</bdi></p>
      <p>{capability === 'text' ? '仅文本模式无法查库，不使用工具或图片。仍可修改指定 SVG。'
        : !canRead ? '未授权查库，模型不能自选参考图。多次调用可能额外计费。'
        : capability === 'source' ? '可参考图标名称和库内 SVG，不发送图片。可能产生多次调用费用。'
        : '可按需查看图标名称、图片和 SVG，可能产生多次调用费用。'}</p>
    </details>}
    {grantNotice && <p role="status">{grantNotice}</p>}
  </div>
}
