import { useRef, useState } from 'react'
import { Check, ChevronDown, Grid2x2, Grid3x3, LayoutGrid, PanelsTopLeft } from 'lucide-react'

const options = [
  ['compact', '紧凑', Grid3x3],
  ['normal', '标准', LayoutGrid],
  ['large', '大图标', Grid2x2],
] as const

export type Density = typeof options[number][0]

export function GridView({ value, onChange }: { value: Density; onChange: (next: Density) => void }) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  function close() {
    setOpen(false)
    toggle.current?.focus()
  }

  return (
    <div className="grid-view" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }} onKeyDown={event => { if (open && event.key === 'Escape') close() }}>
      <button className="lib-action" aria-expanded={open} aria-controls="view-options"
        ref={toggle} onClick={() => setOpen(!open)}>
        <PanelsTopLeft size={16} aria-hidden />视图<ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div id="view-options" role="group" aria-label="网格视图">
          {options.map(([key, label, Icon]) => (
            <button key={key} aria-pressed={value === key} onClick={() => { onChange(key); close() }}>
              <Icon size={16} aria-hidden />{label}{value === key && <Check size={16} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
