import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, History, X } from 'lucide-react'
import { chatCompletion, containsKey, parseConnection, type Connection, type SendResult } from './chat'
import { grantKey, readGrant } from './grants'
import './model.css'

const preferenceKey = 'iconkiln.model'

function savedConnection() {
  try {
    const { address, model } = JSON.parse(localStorage.getItem(preferenceKey) || '{}')
    if (typeof address === 'string' && typeof model === 'string') return { address, model }
  } catch {
    // 浏览器可能禁用本机存储。连接仍可在本页使用。
  }
  return { address: '', model: '' }
}

interface SendRecord extends Connection {
  kind: 'test' | 'generation'
  summary: string
  result?: SendResult
}

function useSettings(projectId: string) {
  const [records, setRecords] = useState<SendRecord[]>([])
  function record(connection: Connection, summary: string, kind: SendRecord['kind'] = 'generation') {
    const entry = { ...connection, summary, kind }
    setRecords(previous => [entry, ...previous])
    return (result: SendResult) => {
      setRecords(previous => previous.map(item => item === entry ? { ...entry, result } : item))
    }
  }

  const dialog = useRef<HTMLDialogElement>(null)
  const [dialogView, setDialogView] = useState<'connection' | 'history'>('connection')
  function openDialog(view: 'connection' | 'history') {
    setDialogView(view)
    dialog.current?.showModal()
  }

  const [{ address, model }, setFields] = useState(savedConnection)
  const [notice, setNotice] = useState('')
  const [key, setKey] = useState('')
  const session = useMemo(() => new AbortController(), [address, model, key])
  const target = parseConnection(address.trim(), model.trim(), key.trim())
  const connection = 'endpoint' in target ? target : null
  const scope = connection?.model ? grantKey(projectId, connection) : ''
  const [grantNotice, setGrantNotice] = useState('')
  const [, refresh] = useState(0)
  const grant = scope && readGrant(scope)
  const access = useMemo(() => {
    if (!grant) return null
    const controller = new AbortController()
    return {
      signal: controller.signal,
      revoke: () => controller.abort('revoked'),
      verify() {
        // storage 通知可能稍后才到。撤回后立即再次授权也会产生不同代次。
        if (readGrant(scope) !== grant) controller.abort('revoked')
        controller.signal.throwIfAborted()
      },
    }
  }, [scope, grant])

  useLayoutEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key && event.key !== scope) return
      if (grant && readGrant(scope) !== grant) access?.revoke()
      setGrantNotice('')
      refresh(previous => previous + 1)
    }
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('storage', sync)
      access?.revoke()
    }
  }, [scope, grant, access])

  function changeGrant(allow: boolean) {
    if (!scope) return
    if (!allow) access?.revoke()
    try {
      if (allow) localStorage.setItem(scope, crypto.randomUUID())
      else localStorage.removeItem(scope)
      setGrantNotice(allow ? '' : '查库授权已撤回。已发送的资料无法收回。')
    } catch {
      setGrantNotice('无法更改查库授权，请检查本机存储权限。')
    }
    refresh(previous => previous + 1)
  }

  useLayoutEffect(() => {
    const leave = () => {
      session.abort()
      setKey('')
    }
    const resume = (event: PageTransitionEvent) => { if (event.persisted) leave() }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', resume)
    return () => {
      session.abort()
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', resume)
    }
  }, [session])

  function editConnection(nextAddress: string, nextModel: string) {
    // 更换地址前仍能识别误粘贴的旧密钥。不能在清除密钥后把它当作普通地址保存。
    const unsafeAddress = containsKey(nextAddress, key.trim())
    const unsafeModel = containsKey(nextModel, key.trim())
    setFields({ address: unsafeAddress ? '' : nextAddress, model: unsafeModel ? '' : nextModel })
    if (nextAddress !== address) setKey('')
    setGrantNotice('')
    setNotice(unsafeAddress || unsafeModel ? '已移除包含密钥的地址或模型名。' : '')
  }

  function changeKey(value: string) {
    if (!value) editConnection(address, model)
    setKey(value)
  }

  function save() {
    if (!connection?.model) return
    try {
      localStorage.setItem(preferenceKey, JSON.stringify({ address: address.trim(), model: connection.model }))
      setNotice('地址和模型名已保存到本机。')
    } catch {
      setNotice('浏览器无法保存连接。仍可在本页测试。')
    }
  }

  return {
    dialog, dialogView, openDialog, address, model, editConnection, changeKey, save, notice, target, connection,
    key, signal: session.signal, access, changeGrant, grantNotice, records, record,
  }
}

const Settings = createContext<ReturnType<typeof useSettings> | null>(null)

export function ModelSession({ children, projectId }: { children: ReactNode; projectId: string }) {
  const value = useSettings(projectId)
  return <Settings.Provider value={value}>{children}</Settings.Provider>
}

export function useModel() {
  const settings = useContext(Settings)
  if (!settings) throw new Error('缺少当前页面的模型连接。')
  return settings
}

export function ModelSettings() {
  const { dialog, dialogView, address, model, editConnection, changeKey, save, notice, target, connection, key, signal, records, record } = useModel()
  const active = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)

  async function testConnection() {
    if (!connection?.model || !key.trim() || pending) return
    const controller = new AbortController()
    active.current = controller
    const request = AbortSignal.any([signal, controller.signal])
    const timer = window.setTimeout(() => controller.abort('timeout'), 20_000)
    setPending(true)
    const finish = record(connection, '独立样本', 'test')
    let result: SendResult
    try {
      const sample = [{ role: 'user', content: '请只回复 OK。' }]
      const reply = await chatCompletion(connection, key.trim(), sample, request, 64 * 1024)
      request.throwIfAborted()
      result = 'error' in reply ? { status: 'error', message: reply.error } : { status: 'success', message: '连接成功' }
    } catch {
      if (controller.signal.reason === 'timeout') {
        result = { status: 'unknown', message: '测试超时，结果未知，未自动重试。请先核对服务端记录。' }
      } else if (request.aborted) {
        result = { status: 'unknown', message: '已停止测试，结果未知。已发出的请求无法收回，服务仍可能计费。' }
      } else {
        result = { status: 'unknown', message: '无法确认请求是否送达，结果未知，未自动重试。请检查网络、跨域设置、本机权限和重定向。' }
      }
    } finally {
      active.current = null
      window.clearTimeout(timer)
    }
    setPending(false)
    finish(result)
  }

  return (
    <dialog className="model-dialog" ref={dialog} aria-labelledby="model-title">
      <div className="model-title">
        <h2 id="model-title">{dialogView === 'history' ? '本页发送记录' : '模型连接'}</h2>
        <button aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      {dialogView === 'connection' && <>
        <p>浏览器直连兼容 Chat Completions 的服务。</p>
        <div className="model-fields">
          <label>服务地址
            <input value={address} placeholder="https://example.com/v1" spellCheck={false}
              autoComplete="off" onChange={e => editConnection(e.target.value, model)} />
          </label>
          <label>模型名
            <input value={model} placeholder="输入模型名" spellCheck={false}
              autoComplete="off" onChange={e => editConnection(address, e.target.value)} />
          </label>
        </div>
        <div className="model-key">
          <label htmlFor="model-key">API Key</label>
          <button onClick={() => changeKey('')} disabled={!key}>清除本页密钥</button>
        </div>
        <input id="model-key" type="password" autoComplete="off" placeholder="仅供本页认证" disabled={'reason' in target && target.reason === 'unsupportedKey'}
          value={key} onChange={e => changeKey(e.target.value)} aria-describedby="model-policy" />
        <p id="model-policy">只用服务方允许网页使用的密钥。刷新、离开或更换地址后需重新填写。</p>

        <div className="model-recipient">
          <div><ArrowUpRight size={16} aria-hidden="true" />接收方</div>
          {!address ? <p>填写服务地址后可核对实际请求网址。</p>
            : 'reason' in target ? <p role="alert">{target.message}</p>
            : <p><bdi>{target.endpoint}</bdi> · <bdi>{target.model || '待填写模型名'}</bdi></p>}
          <p>仅发送独立样本，不含项目内容或候选。测试可能产生费用。</p>
        </div>
        <div className="model-actions">
          <button className="model-test" disabled={!connection?.model || !key.trim() || pending}
            onClick={testConnection}>测试连接</button>
          {pending && <button onClick={() => active.current?.abort()}>停止测试</button>}
          <button disabled={!connection?.model} onClick={save}>保存连接</button>
        </div>
        <p role="status">{notice || '本机保存服务地址和模型名，查库授权按项目和连接单独保存。'}</p>
      </>}
      <section className="model-log" aria-label="本页发送记录" aria-live="polite">
        {dialogView === 'connection' && <h3><History size={16} aria-hidden="true" />本页发送记录</h3>}
        {records.length === 0 ? <p>本页还没有发送请求。</p> : (
          <ol>
            {records.map(({ endpoint, model, kind, summary, result }, index) => (
              <li key={records.length - index}>
                <strong className={kind === 'test' && result?.status === 'success' ? 'model-ok' : ''}>
                  {result?.message ?? (kind === 'test' ? '正在测试…' : '已发起，等待回复…')}
                </strong>
                <p>{summary} · <bdi>{model}</bdi> · <bdi>{endpoint}</bdi></p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </dialog>
  )
}
