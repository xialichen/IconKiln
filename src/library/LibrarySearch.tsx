import { useLayoutEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { isMarked, type Icon, type Project } from '../projects/project'
import './search.css'

export function searchIcons({ icons, activeMarkSetId }: Project, query: string, selected: Set<string>) {
  const terms = query.toLowerCase().split('|').map(term => term.trim()).filter(Boolean)
  if (!terms.length) return icons
  return icons.filter(icon => terms.some(term => {
    if (term === ':selected') return selected.has(icon.id)
    if (term === ':marked') return isMarked(icon, activeMarkSetId)
    return icon.name.toLowerCase().includes(term) || icon.tags.some(tag => tag.toLowerCase().includes(term))
  }))
}

interface SearchPosition {
  query: string
  scrollTop?: number
  anchor?: { id: string; offset: number }
}

// 收起候选区后网格会重新分列。记住首个可见图标与网格顶部的距离。
function position(query: string, grid: HTMLElement | null): SearchPosition {
  if (!grid?.scrollTop) return { query, scrollTop: 0 }
  const { scrollTop } = grid
  for (const tile of grid.querySelectorAll<HTMLElement>('[data-icon]')) {
    const offset = tile.offsetTop - scrollTop
    if (offset + tile.offsetHeight > 0) return { query, scrollTop, anchor: { id: tile.dataset.icon!, offset } }
  }
  return { query, scrollTop }
}

interface View extends SearchPosition {
  target?: string
  renamed?: Pick<Icon, 'id' | 'name'> & { index: number }
  origin?: SearchPosition
}

export function useLibrarySearch(project: Project, selected: Set<string>) {
  const [view, setView] = useState<View>({ query: '' })
  const [dragStartSelection, setDragStartSelection] = useState<Set<string>>()
  const matches = searchIcons(project, view.query, dragStartSelection ?? selected)
  const grid = useRef<HTMLDivElement>(null)

  function locate(id: string) {
    if (!project.icons.some(icon => icon.id === id)) return
    if (matches.some(icon => icon.id === id)) setView({ ...view, target: id })
    else setView({ query: '', target: id, origin: position(view.query, grid.current) })
  }

  useLayoutEffect(() => {
    if (!view.target) {
      if (view.renamed) grid.current?.focus({ preventScroll: true })
      if (grid.current && view.scrollTop !== undefined) {
        const anchor = view.anchor
        const tile = anchor && grid.current.querySelector<HTMLElement>(`[data-icon="${CSS.escape(anchor.id)}"]`)
        grid.current.scrollTop = tile && anchor ? tile.offsetTop - anchor.offset : view.scrollTop
      }
      return
    }
    const button = grid.current?.querySelector<HTMLButtonElement>('[data-located]')
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'center' })
  }, [view])

  function showRename({ id, name }: Icon, next: Project) {
    if (!view.query) return
    const index = matches.findIndex(icon => icon.id === id)
    if (index >= 0 && !searchIcons(next, view.query, selected).some(icon => icon.id === id)) {
      setView({ query: view.query, renamed: { id, name, index } })
    }
  }

  const { query, target, origin, renamed } = view
  return {
    query, target, matches, locate, grid, showRename, renamed,
    back: origin && { query: origin.query, restore: () => setView(origin) },
    setQuery: (query: string) => setView({ query }),
    onDragChange: (dragging: boolean) => setDragStartSelection(dragging ? selected : undefined),
  }
}

export function LibrarySearch({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="library-search">
      <Search size={16} aria-hidden />
      <input ref={input} type="search" aria-label="搜索图标" placeholder="搜索图标"
        title="按名称或标签搜索。多个关键词用 | 分隔，输入 :selected 查看选区，:marked 查看已标记图标"
        autoComplete="off" spellCheck={false} value={query} onChange={event => onChange(event.target.value)} />
      {query && (
        <button aria-label="清空搜索" title="清空搜索" onClick={() => {
          onChange('')
          input.current?.focus()
        }}>
          <X size={15} aria-hidden />
        </button>
      )}
    </div>
  )
}
