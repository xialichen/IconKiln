import { useEffect, useId, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { containsKey } from './chat'
import { customInstructions, defaultAiInstructions } from './instructions'
import { useModel } from './ModelSettings'
import './instructions.css'

export function AiInstructionsField({ value, onChange, disabled }: {
  value: string
  onChange: (text: string) => void
  disabled?: boolean
}) {
  const hint = useId()
  return (
    <div className="ai-instructions">
      <p id={hint}>自定义指令会存入项目备份，并在生成和修改时发给当前模型。请勿填写密钥。</p>
      <textarea aria-label="项目 AI 指令" aria-describedby={hint} rows={8} disabled={disabled}
        value={value} onChange={event => onChange(event.target.value)}
        placeholder="留空并保存将使用默认指令" />
      <div className="instructions-options">
        <span>参考图标库需单独授权。</span>
        <button type="button" disabled={disabled || value === defaultAiInstructions}
          onClick={() => onChange(defaultAiInstructions)}>
          <RotateCcw size={13} aria-hidden />恢复默认
        </button>
      </div>
    </div>
  )
}

export function AiInstructionsDialog({ instructions, onSave, onClose }: {
  instructions?: string
  onSave?: (instructions?: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { key } = useModel()
  const [draft, setDraft] = useState(instructions ?? defaultAiInstructions)
  const next = customInstructions(draft)
  const hasKey = !!next && containsKey(next, key.trim())
  useEffect(() => { dialog.current?.showModal() }, [])

  return (
    <dialog className="instructions-dialog" ref={dialog} aria-labelledby="instructions-title" onClose={onClose}>
      <form method="dialog" onSubmit={() => {
        if (!hasKey && instructions !== next) onSave?.(next)
      }}>
        <h2 id="instructions-title">项目 AI 指令</h2>
        <AiInstructionsField value={draft} onChange={setDraft} disabled={!onSave} />
        {hasKey && <p role="alert">请移除指令中的本页密钥。</p>}
        <div className="instructions-actions">
          <button type="button" className="lib-action" onClick={() => dialog.current?.close()}>取消</button>
          <button className="lib-action primary" disabled={!onSave || hasKey || next === instructions}>保存指令</button>
        </div>
      </form>
    </dialog>
  )
}
