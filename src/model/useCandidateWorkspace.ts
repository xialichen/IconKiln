import { useEffect, useRef, useState } from 'react'
import type { Icon } from '../projects/project'
import type { Candidate, Capability } from './generate'

// 生成只有一个入口。每次发起修改都固定一个起点，只有来自图标库的起点有替换目标。
export interface EditSession {
  id: number
  base: Candidate
  original?: Icon
  preview?: Candidate
}

export function useCandidateWorkspace() {
  const serial = useRef(0)
  const [generation, setGeneration] = useState<number>()
  const [edits, setEdits] = useState<EditSession[]>([])
  const [lastEdit, setLastEdit] = useState<number>()
  const [active, setActive] = useState<number>()
  const [hidden, setHidden] = useState(false)
  const [capability, setCapability] = useState<Capability>('tools')

  useEffect(() => {
    function leave() {
      setGeneration(undefined)
      setEdits([])
      setLastEdit(undefined)
      setActive(undefined)
      setHidden(false)
      setCapability('tools')
    }
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [])

  function show(id: number) {
    setActive(id)
    if (id !== generation) setLastEdit(id)
    setHidden(false)
  }

  function generate() {
    const id = generation ?? ++serial.current
    setGeneration(id)
    setActive(id)
    setHidden(false)
  }

  function edit(base: Candidate, original?: Icon) {
    const id = ++serial.current
    setEdits(previous => [...previous, { id, base, original }])
    show(id)
  }

  function preview(id: number, item?: Candidate) {
    setEdits(previous => previous.map(entry => entry.id === id ? { ...entry, preview: item } : entry))
  }

  function clear() {
    if (active === generation) {
      setGeneration(undefined)
      setActive(lastEdit)
    } else {
      const rest = edits.filter(entry => entry.id !== active)
      const next = rest.at(-1)?.id
      setEdits(rest)
      setLastEdit(next)
      setActive(next ?? generation)
    }
    setHidden(false)
  }

  return {
    generation, edits, lastEdit, active, hidden, show, generate, edit, preview, clear,
    open: active !== undefined && !hidden, hide: () => setHidden(true),
    capability, setCapability,
  }
}

export type CandidateWorkspace = ReturnType<typeof useCandidateWorkspace>
