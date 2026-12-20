import { Folder } from 'lucide-react'
import { type Project, projectUrl } from './project'

const modified = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
})

export function ProjectList({ projects }: { projects: Project[] }) {
  return (
    <main className="projects">
      <h1>项目列表</h1>
      <table>
        <thead>
          <tr><th>项目名称</th><th>图标数量</th><th>最后修改</th></tr>
        </thead>
        <tbody>
          {projects.map(project => (
            <tr key={project.id}>
              <td>
                <a href={projectUrl(project)}>
                  <Folder size={21} aria-hidden="true" />{project.name}
                </a>
              </td>
              <td>{project.icons.length} 枚图标</td>
              <td>
                <time dateTime={new Date(project.updatedAt).toISOString()}>
                  {modified.format(project.updatedAt)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}
