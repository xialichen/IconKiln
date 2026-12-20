import { LayoutGrid } from 'lucide-react'
import type { Project } from '../projects/project'

export function Library({ project }: { project: Project }) {
  return (
    <section className="library" aria-label="图标库">
      <div className="library-tools">
        <LayoutGrid size={20} aria-hidden="true" />
        <h2>图标库</h2>
        <span className="count">{project.icons.length} 枚图标</span>
      </div>
      <div className="empty">
        <img src="/empty.svg" alt="" width={320} height={190} />
        <h3>图标库还是空的</h3>
        <p>入库后的图标和字体码位会随项目一起保存。</p>
      </div>
    </section>
  )
}
