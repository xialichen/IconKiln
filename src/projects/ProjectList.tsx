import { useState } from 'react'
import { ArrowDownWideNarrow, ArrowUpWideNarrow, Folder, Pencil, Plus, Trash2 } from 'lucide-react'
import { colorOf, type Project, projectColors, projectUrl } from './project'
import { ProjectDialog, type ProjectAction } from './ProjectDialog'
import './projects.css'

const timestamp = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

const byName = new Intl.Collator('zh-CN', { numeric: true })
const sortOptions = {
  updated: { label: '最后修改', compare: (a: Project, b: Project) => b.updatedAt - a.updatedAt },
  name: { label: '项目名称', compare: (a: Project, b: Project) => byName.compare(a.name, b.name) },
  created: { label: '创建时间', compare: (a: Project, b: Project) => b.createdAt - a.createdAt },
  color: {
    label: '项目颜色',
    compare: (a: Project, b: Project) => projectColors.indexOf(colorOf(a)) - projectColors.indexOf(colorOf(b)),
  },
}

export function ProjectList({ projects: initial }: { projects: Project[] }) {
  const [projects, setProjects] = useState(initial)
  const [action, setAction] = useState<ProjectAction | null>(null)
  const [sort, setSort] = useState<keyof typeof sortOptions>('updated')
  const [reversed, setReversed] = useState(false)
  const ordered = projects.toSorted(sortOptions[sort].compare)
  if (reversed) ordered.reverse()
  const Direction = reversed ? ArrowUpWideNarrow : ArrowDownWideNarrow

  return (
    <main className="projects">
      <div className="project-tools">
        <h1>项目列表</h1>
        <select aria-label="排序" value={sort} onChange={event => {
          setSort(event.target.value as keyof typeof sortOptions)
          setReversed(false)
        }}>
          {Object.entries(sortOptions).map(([key, option]) => (
            <option key={key} value={key}>{option.label}</option>
          ))}
        </select>
        <button title="反向排序" aria-label="反向排序" aria-pressed={reversed}
          onClick={() => setReversed(!reversed)}>
          <Direction size={17} aria-hidden="true" />
        </button>
        <button className="primary" onClick={() => setAction({ kind: 'create' })}>
          <Plus size={17} aria-hidden="true" />新建项目
        </button>
      </div>
      <table>
        <thead>
          <tr><th>项目名称</th><th>图标数量</th><th>最后修改</th><th>操作</th></tr>
        </thead>
        <tbody>
          {!projects.length && <tr><td colSpan={4} className="no-projects">还没有项目</td></tr>}
          {ordered.map(project => {
            const color = colorOf(project)
            return (
              <tr key={project.id}>
                <td>
                  <a href={projectUrl(project)} aria-label={project.name}>
                    <Folder size={21} role="img" aria-label={color.name}
                      color={color.hex} fill={color.hex} fillOpacity={0.14} />
                    {project.name}
                  </a>
                </td>
                <td>{project.icons.length} 枚图标</td>
                <td>
                  <time dateTime={new Date(project.updatedAt).toISOString()}>
                    {timestamp.format(project.updatedAt)}
                  </time>
                  {sort === 'created' && <small>创建于 {timestamp.format(project.createdAt)}</small>}
                </td>
                <td>
                  <div className="project-row-actions">
                    <button className="icon-button" title="编辑项目" aria-label="编辑项目"
                      onClick={() => setAction({ kind: 'edit', project })}>
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    <button className="icon-button delete" title="删除项目" aria-label="删除项目"
                      onClick={() => setAction({ kind: 'delete', project })}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {action && (
        <ProjectDialog action={action} onClose={() => setAction(null)}
          onSave={saved => setProjects(projects.map(project => project.id === saved.id ? saved : project))}
          onDelete={deleted => setProjects(projects.filter(project => project.id !== deleted.id))} />
      )}
    </main>
  )
}
