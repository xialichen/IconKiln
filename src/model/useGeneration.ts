import { useLayoutEffect, useRef, useState } from 'react'
import type { Icon } from '../projects/project'
import { generate, type Candidate, type Capability, type GenerationInput } from './generate'
import { referenceLookup } from './libraryTools'
import { useModel } from './ModelSettings'

export interface Round {
  input: GenerationInput
  candidates: Candidate[]
}

export function useGeneration({ active, icons, aiInstructions, capability, onPreview, refresh }: {
  active: boolean
  icons: Icon[]
  aiInstructions?: string
  capability: Capability
  onPreview: (candidate: Candidate) => void
  refresh?: () => Promise<unknown>
}) {
  const { connection, key, signal, access, record } = useModel()
  const task = useRef<AbortController | null>(null)
  const library = useRef<ReturnType<typeof referenceLookup> | null>(null)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [rounds, setRounds] = useState<Round[]>([])
  const [prompt, setPrompt] = useState('')
  const ready = !!(connection?.model && key.trim())
  const canRead = !!access && capability !== 'text'

  useLayoutEffect(() => () => task.current?.abort(), [])
  useLayoutEffect(() => {
    if (!active) task.current?.abort()
    else if (library.current && !library.current.update(icons)) task.current?.abort('changed')
  }, [active, icons])

  async function submit(input: GenerationInput, retry = false) {
    if (!connection || !ready || !input.prompt || task.current) return
    setBusy(true)
    setErrors([])
    const draft = prompt
    if (!retry) setPrompt('')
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
        onPreview(candidate)
      }
      first = false
    }
    try {
      if (canRead) library.current = referenceLookup(icons, key.trim(), capability === 'tools', verify)
      await generate({
        ...input, aiInstructions, connection, capability, lookup: library.current?.lookup, key: key.trim(),
        signal: request, verify, record, report, deliver, beforeDelivery: refresh,
      })
    } catch {
      if (request.reason === 'timeout') report('本机处理超时，后续请求未发送。请减少本次生成数量后重试。')
      else if (request.aborted) report('已停止生成，后续请求未发送。已发出的请求无法收回。')
      else report('无法处理候选，请调整需求后重试。')
    } finally {
      if (!retry && (first || request.aborted)) setPrompt(current => current || draft)
      task.current = null
      library.current = null
      clearTimeout(timer)
      setBusy(false)
    }
  }

  return { rounds, ready, busy, errors, prompt, setPrompt, setErrors, submit, stop: () => task.current?.abort() }
}
