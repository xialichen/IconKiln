import { useRef, useState } from 'react'
import { ArrowDownWideNarrow, ArrowUpWideNarrow, Download, Folder, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { downloadBackup } from './backup'
import { useFileDrop } from '../library/useFileDrop'
import { BackupIssue, restoreBackup } from './restore'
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

function Backup({ project }: { project: Project }) {
  const [status, setStatus] = useState<string>()
  function download() {
    try {
      downloadBackup(project)
      setStatus('已发起下载，请核对文件')
    } catch {
      setStatus('下载失败，请重试')
    }
  }
  return (
    <td>
      <button className="icon-button" onClick={download}>
        <Download size={16} aria-hidden />下载项目备份
      </button>
      {status && <small role="status">{status}</small>}
    </td>
  )
}

export function ProjectList({ projects: initial }: { projects: Project[] }) {
  const [projects, setProjects] = useState(initial)
  const [action, setAction] = useState<ProjectAction | null>(null)
  const [sort, setSort] = useState<keyof typeof sortOptions>('updated')
  const [reversed, setReversed] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [restoring, setRestoring] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()

  const drop = useFileDrop(files => {
    if (restoring || action) return
    if (files.length !== 1) setMessage({ text: '请一次拖入一份项目备份。', error: true })
    else void restore(files[0])
  })

  async function restore(file: File) {
    setRestoring(true)
    setMessage({ text: '正在检查项目备份…' })
    try {
      const project = await restoreBackup(file, (done, total) => {
        if (done % 10 === 0) setMessage({ text: `正在检查图形… ${done} / ${total}` })
      })
      setProjects(previous => [project, ...previous])
      setMessage({ text: '已恢复为独立项目「' + project.name + '」。' })
    } catch (error) {
      const reason = error instanceof BackupIssue ? error.message : '无法写入本机，请检查存储空间后重试。'
      setMessage({ text: '未恢复项目。' + reason + '已有项目未变。', error: true })
    } finally {
      setRestoring(false)
    }
  }
  const ordered = projects.toSorted(sortOptions[sort].compare)
  if (reversed) ordered.reverse()
  const Direction = reversed ? ArrowUpWideNarrow : ArrowDownWideNarrow

  return (
    <main className="projects" {...drop}>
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
        <input type="file" ref={picker} aria-label="选择项目备份" hidden accept=".json,application/json"
          disabled={restoring} onChange={event => {
            const file = event.target.files?.[0]
            if (file) void restore(file)
            event.target.value = ''
          }} />
        <button disabled={restoring} onClick={() => picker.current?.click()}>
          <Upload size={17} aria-hidden />恢复项目
        </button>
        <button className="primary" onClick={() => setAction({ kind: 'create' })}>
          <Plus size={17} aria-hidden="true" />新建项目
        </button>
      </div>
      <p className="restore-message" role={message?.error ? 'alert' : 'status'}>
        {message?.text ?? '选择或拖入单个项目备份，恢复为独立项目。已有项目会保留。'}
      </p>
      <table>
        <thead>
          <tr><th>项目名称</th><th>图标数量</th><th>最后修改</th><th>项目备份</th><th>操作</th></tr>
        </thead>
        <tbody>
          {!projects.length && <tr><td colSpan={5} className="no-projects">还没有项目</td></tr>}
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
                <Backup key={project.revision} project={project} />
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
          onSave={saved => setProjects(previous => previous.map(project => project.id === saved.id ? saved : project))}
          onDelete={deleted => setProjects(previous => previous.filter(project => project.id !== deleted.id))} />
      )}
    </main>
  )
}
