import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { Flag, SearchX } from 'lucide-react'
import { isMarked, type Icon } from '../projects/project'
import { svgImage } from '../svg/check'

export function SelectionToolbar({ matches, selection, onShowSelection, children }: {
  matches: Icon[]
  selection: Icon[]
  onShowSelection: () => void
  children?: ReactNode
}) {
  const single = selection.length === 1 ? selection[0] : undefined
  const name = single && matches.some(icon => icon.id === single.id) ? single.name : undefined
  return (
    <div role="toolbar" aria-label="选区" className="selection-toolbar">
      <div aria-live="polite">
        匹配 {matches.length}
        {selection.length > 0 && <> · {name ? <strong title={name}>{name}</strong> : (
          <button className="show-selection" title="查看已选图标" onClick={onShowSelection}>已选 {selection.length}</button>
        )}</>}
      </div>
      {children}
    </div>
  )
}

export function IconGrid({ grid, target, renamedIndex, icons, activeMarkSetId, selected, onSelect, onDragChange, onMark, onRename, currentButton, comparing }: {
  grid: RefObject<HTMLDivElement | null>
  target?: string
  renamedIndex?: number
  icons: Icon[]
  activeMarkSetId: string
  selected: Set<string>
  onSelect: (ids: Set<string>) => void
  onDragChange: (dragging: boolean) => void
  onMark?: (icon: Icon, add: boolean) => void
  currentButton: RefObject<HTMLButtonElement | null>
  onRename?: (icon: Icon) => void
  comparing: boolean
}) {
  useLayoutEffect(() => {
    // 窄屏时候选区在图标库上方。打开或入库后保留用户当前的创作位置。
    if (comparing && matchMedia('(max-width: 790px)').matches) return
    if (!drag.current) currentButton.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, comparing, currentButton])

  const drag = useRef<{ x: number; y: number; pointerId: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    dragged.current = false
    if (!icons.length || event.button !== 0 || !event.isPrimary || event.pointerType === 'touch') return
    const button = (event.target as Element).closest('button')
    if (button?.classList.contains('icon-mark')) return
    const { currentTarget: grid, clientX: x, clientY: y, pointerId } = event
    drag.current = { x, y, pointerId }
    const target = button ?? grid
    target.setPointerCapture(pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.pointerId !== event.pointerId || !box.current) return
    const { currentTarget: grid, clientX: x, clientY: y } = event
    const width = Math.abs(x - start.x)
    const height = Math.abs(y - start.y)
    if (!dragged.current && Math.max(width, height) < 4) return
    // 拖动时选区实时变化，松手前固定网格宽度和 :selected 的筛选范围。
    const origin = grid.getBoundingClientRect()
    if (!dragged.current) {
      grid.style.width = origin.width + 'px'
      onDragChange(true)
    }
    dragged.current = true
    const left = Math.min(x, start.x)
    const top = Math.min(y, start.y)
    box.current.hidden = false
    Object.assign(box.current.style, {
      left: left - origin.left + grid.scrollLeft + 'px', top: top - origin.top + grid.scrollTop + 'px',
      width: width + 'px', height: height + 'px',
    })
    const next = new Set<string>()
    grid.querySelectorAll('.icon-view').forEach((button, index) => {
      const rect = button.getBoundingClientRect()
      if (left <= rect.right && left + width >= rect.left && top <= rect.bottom && top + height >= rect.top) {
        next.add(icons[index].id)
      }
    })
    if (next.size !== selected.size || [...next].some(id => !selected.has(id))) onSelect(next)
  }

  function endDrag() {
    if (dragged.current) onDragChange(false)
    drag.current = null
    if (box.current) box.current.hidden = true
    if (grid.current) grid.current.style.width = ''
  }

  function select(id: string, additive: boolean) {
    const next = new Set(additive ? selected : [])
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onSelect(next)
  }

  function navigate(event: KeyboardEvent<HTMLElement>, index?: number) {
    if (!grid.current || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && index !== undefined && onRename) {
      event.preventDefault()
      onSelect(new Set([icons[index].id]))
      onRename(icons[index])
      return
    }
    if (!event.key.startsWith('Arrow')) return
    event.preventDefault()
    const columns = getComputedStyle(grid.current).gridTemplateColumns.split(' ').length
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }
    const offset = offsets[event.key]
    // 改名移出搜索后，下一枚已补到原来的位置。等用户按方向键才改变选区。
    const next = index !== undefined ? index + offset
      : Math.max(0, Math.min(icons.length - 1, (renamedIndex ?? 0) + offset - Number(offset > 0)))
    if (!icons[next]) return
    grid.current.querySelectorAll<HTMLButtonElement>('.icon-view')[next].focus()
    onSelect(new Set([icons[next].id]))
  }

  return (
    <div ref={grid} className="icon-grid" tabIndex={-1} onPointerDown={startDrag} onPointerMove={moveDrag}
      onKeyDown={event => {
        if (event.target === event.currentTarget && renamedIndex !== undefined) navigate(event)
      }}
      onLostPointerCapture={endDrag} onClickCapture={event => {
        if (dragged.current && event.detail) event.stopPropagation()
        else if (icons.length && event.target === event.currentTarget) onSelect(new Set())
      }}>
      <div ref={box} className="selection-box" hidden />
      {!icons.length && (
        <p className="no-search-results"><SearchX size={26} aria-hidden />没有匹配的图标</p>
      )}
      {icons.map((icon, index) => {
        const marked = isMarked(icon, activeMarkSetId)
        return (
          <div className="icon-tile" data-icon={icon.id} key={icon.id}>
            <button className="icon-view" data-located={target === icon.id || undefined}
              aria-pressed={selected.has(icon.id)} aria-label={'查看 ' + icon.name}
              ref={selected.size === 1 && selected.has(icon.id) ? currentButton : undefined}
              onKeyDown={event => navigate(event, index)}
              onClick={event => select(icon.id, event.ctrlKey || event.metaKey)} title={icon.name}>
              <img draggable={false} loading="lazy" decoding="async" src={svgImage(icon.svg)} alt="" width={36} height={36} />
              <span>{icon.name}</span>
            </button>
            <button className="icon-mark" aria-pressed={marked} aria-label={'标记 ' + icon.name}
              title={marked ? '取消标记' : '标记，随项目保存'} disabled={!onMark} onClick={() => onMark?.(icon, !marked)}>
              <Flag size={15} fill={marked ? 'currentColor' : 'none'} aria-hidden />
            </button>
          </div>
        )
      })}
    </div>
  )
}
