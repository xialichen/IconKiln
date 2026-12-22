import { useRef } from 'react'
import { Search, X } from 'lucide-react'
import type { Project } from '../projects/project'
import './search.css'

export function searchIcons({ icons, activeMarkSetId }: Project, query: string, selected: Set<string>) {
  const terms = query.toLowerCase().split('|').map(term => term.trim()).filter(Boolean)
  if (!terms.length) return icons
  return icons.filter(icon => terms.some(term => {
    if (term === ':selected') return selected.has(icon.id)
    if (term === ':marked') return icon.markSetIds.includes(activeMarkSetId)
    return icon.name.toLowerCase().includes(term)
  }))
}

export function LibrarySearch({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="library-search">
      <Search size={16} aria-hidden />
      <input ref={input} type="search" aria-label="搜索图标" placeholder="搜索图标"
        title="多个关键词用 | 分隔，输入 :selected 查看选区，:marked 查看已标记图标"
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
