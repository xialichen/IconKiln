import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, History, SlidersHorizontal, X } from 'lucide-react'
import { chatCompletion, containsKey, openAIKeyPolicy, parseConnection, type Connection } from './chat'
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

function useSettings(projectId: string) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [{ address, model }, setFields] = useState(savedConnection)
  const [notice, setNotice] = useState('')
  const [key, setKey] = useState('')
  const session = useMemo(() => new AbortController(), [address, model, key])
  const target = parseConnection(address.trim(), model.trim(), key.trim())
  const connection = typeof target === 'string' ? null : target
  const scope = connection?.model ? grantKey(projectId, connection) : ''
  const [grantError, setGrantError] = useState('')
  const [, refresh] = useState(0)
  const grant = scope && readGrant(scope)

  function changeGrant(allow: boolean) {
    if (!scope) return
    try {
      if (allow) localStorage.setItem(scope, crypto.randomUUID())
      else localStorage.removeItem(scope)
      setGrantError('')
    } catch {
      setGrantError('无法更改查库授权，请检查本机存储权限。')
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
    dialog, address, model, editConnection, changeKey, save, notice, target, connection,
    key, signal: session.signal, grant, changeGrant, grantError,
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
  const { dialog, address, model, editConnection, changeKey, save, notice, target, connection, key, signal } = useModel()
  const active = useRef<AbortController | null>(null)
  const [records, setRecords] = useState<(Connection & { result?: string })[]>([])
  const pending = records.length > 0 && !records[0].result

  async function testConnection() {
    if (!connection?.model || !key.trim() || pending) return
    const controller = new AbortController()
    active.current = controller
    const request = AbortSignal.any([signal, controller.signal])
    const timer = window.setTimeout(() => controller.abort('timeout'), 20_000)
    setRecords(previous => [connection, ...previous])
    let result: string
    try {
      const sample = [{ role: 'user', content: '请只回复 OK。' }]
      const reply = await chatCompletion(connection, key.trim(), sample, request, 64 * 1024)
      request.throwIfAborted()
      result = 'error' in reply ? reply.error : '连接成功'
    } catch {
      if (controller.signal.reason === 'timeout') {
        result = '测试超时，结果未知，未自动重试。请先核对服务端记录。'
      } else if (request.aborted) {
        result = '已停止测试，结果未知。已发出的请求无法收回，服务仍可能计费。'
      } else {
        result = '无法确认请求是否送达，结果未知，未自动重试。请检查网络、跨域设置、本机权限和重定向。'
      }
    } finally {
      active.current = null
      window.clearTimeout(timer)
    }
    setRecords(previous => previous.map(entry => entry === connection ? { ...connection, result } : entry))
  }

  return (
    <>
      <button className="model-open" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <SlidersHorizontal size={16} aria-hidden="true" />连接模型
      </button>
      <dialog className="model-dialog" ref={dialog} aria-labelledby="model-title">
        <div className="model-title">
          <h2 id="model-title">模型连接</h2>
          <button aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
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
        <input id="model-key" type="password" autoComplete="off" placeholder="仅供本页认证" disabled={target === openAIKeyPolicy}
          value={key} onChange={e => changeKey(e.target.value)} aria-describedby="model-policy" />
        <p id="model-policy">只用服务方允许网页使用的密钥。刷新、离开或更换地址后需重新填写。</p>

        <div className="model-recipient">
          <div><ArrowUpRight size={16} aria-hidden="true" />接收方</div>
          {!address ? <p>填写服务地址后可核对实际请求网址。</p>
            : typeof target === 'string' ? <p role="alert">{target}</p>
            : <p><bdi>{target.endpoint}</bdi> · <bdi>{target.model || '待填写模型名'}</bdi></p>}
          <p>仅发送独立样本，不含项目内容或候选。测试可能产生费用。</p>
        </div>
        <div className="model-actions">
          <button className="model-test" disabled={!connection?.model || !key.trim() || pending}
            onClick={testConnection}>测试连接</button>
          {pending && <button onClick={() => active.current?.abort()}>停止测试</button>}
          <button disabled={!connection?.model} onClick={save}>保存连接</button>
        </div>
        <p role="status">{notice || '仅将服务地址和模型名保存到本机。'}</p>
        <section className="model-log" aria-label="本页发送记录" aria-live="polite">
          <h3><History size={16} aria-hidden="true" />本页发送记录</h3>
          {records.length === 0 ? <p>本页还没有发送请求。</p> : (
            <ol>
              {records.map(({ endpoint, model, result }, index) => (
                <li key={records.length - index}>
                  <strong className={result === '连接成功' ? 'model-ok' : ''}>{result ?? '正在测试…'}</strong>
                  <p>独立样本 · <bdi>{model}</bdi> · <bdi>{endpoint}</bdi></p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </dialog>
    </>
  )
}
