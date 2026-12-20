import { useEffect, useState } from 'react'
import { Check, Copy, LayoutGrid, Upload } from 'lucide-react'
import { ExportSvg } from '../export/ExportSvg'
import type { Project } from '../projects/project'
import { svgImage } from '../svg/check'
import { addIcon } from './addIcon'
import { ImportDialog } from './ImportDialog'
import './library.css'

function CopySvg({ svg }: { svg: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  useEffect(() => {
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])

  async function copy() {
    try {
      await navigator.clipboard.writeText(svg)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return (
    <div className="copy-svg" aria-live="polite">
      {status === 'manual' && (
        <label>无法写入剪贴板，请手动复制
          <textarea readOnly value={svg} aria-label="库内 SVG" onFocus={event => event.target.select()} />
        </label>
      )}
      <button className="lib-action" onClick={copy}>
        {status === 'copied' ? <><Check size={16} aria-hidden />已复制</> : <><Copy size={16} aria-hidden />复制 SVG</>}
      </button>
    </div>
  )
}

export function Library({ project, onEdit }: { project: Project; onEdit?: (next: Project) => void }) {
  const [importing, setImporting] = useState(false)
  const [currentId, setCurrentId] = useState<string>()
  const current = project.icons.find(icon => icon.id === currentId)
  const importButton = (
    <button className="lib-action primary" disabled={!onEdit} onClick={() => setImporting(true)}>
      <Upload size={17} aria-hidden />导入 SVG
    </button>
  )

  function adopt(name: string, svg: string) {
    const next = addIcon(project, name, svg)
    onEdit?.(next)
    setCurrentId(next.icons.at(-1)?.id)
    setImporting(false)
  }

  return (
    <section className="library" aria-label="图标库">
      <div className="library-tools">
        <LayoutGrid size={20} aria-hidden="true" />
        <h2>图标库</h2>
        <span className="count">{project.icons.length} 枚图标</span>
        {project.icons.length > 0 && importButton}
        <ExportSvg icons={project.icons} />
      </div>
      {project.icons.length === 0 ? (
        <div className="empty">
          <img src="/empty.svg" alt="" width={320} height={190} />
          <h3>图标库还是空的</h3>
          <p>请先将 SVG 入库，再导出整套图标。图标和字体码位会随项目一起保存。</p>
          {importButton}
        </div>
      ) : (
        <div className="icon-grid">
          {project.icons.map(icon => (
            <button key={icon.id} aria-pressed={current === icon} aria-label={'查看 ' + icon.name}
              onClick={() => setCurrentId(icon.id)}>
              <img src={svgImage(icon.svg)} alt="" width={36} height={36} />
              <span>{icon.name}</span>
            </button>
          ))}
        </div>
      )}
      {current && (
        <section className="icon-details" aria-label="图标详情">
          <img src={svgImage(current.svg)} alt={current.name} width={72} height={72} />
          <div>
            <h3>{current.name}</h3>
            <span>字体码位 <code>U+{current.codepoint.toString(16).toUpperCase()}</code></span>
          </div>
          <CopySvg key={current.id} svg={current.svg} />
        </section>
      )}
      {importing && <ImportDialog onCancel={() => setImporting(false)} onAdopt={adopt} />}
    </section>
  )
}
