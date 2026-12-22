import { useState } from 'react'
import { changeIcon, type Icon, type Project } from '../projects/project'
import { iconNameAllocator } from './addIcon'

function planRename(icons: Icon[], targets: Icon[], find: string, replacement: string) {
  const changes = new Map<Icon, string>()
  if (!find) return { changes }
  for (const icon of targets) {
    const name = icon.name.replaceAll(find, () => replacement).trim()
    if (name !== icon.name) changes.set(icon, name)
  }
  if (!changes.size) return { changes }
  let empty: Icon | undefined
  // 同批释放的名称可以复用。其余名称保留，按库内顺序为冲突项追加数字。
  const reserveName = iconNameAllocator(icons.filter(icon => !changes.has(icon)).map(icon => icon.name))
  for (const [icon, base] of changes) {
    if (!base) {
      empty ??= icon
      continue
    }
    const name = reserveName(base)
    if (name === icon.name) changes.delete(icon)
    else changes.set(icon, name)
  }
  return { changes, empty }
}

export function BatchRename({ project, targets, onEdit }: {
  project: Project
  targets: Icon[]
  onEdit?: (next: Project) => void
}) {
  const [find, setFind] = useState('')
  const [replacement, setReplacement] = useState('')
  const { changes, empty } = planRename(project.icons, targets, find, replacement)
  const disabled = !onEdit || !changes.size || !!empty

  function rename() {
    if (disabled) return
    const icons = project.icons.map(icon => {
      const name = changes.get(icon)
      return name ? changeIcon(icon, { name }) : icon
    })
    onEdit({ ...project, icons })
  }

  return (
    <div className="batch-rename">
      <div className="panel-fields">
        <label>查找
          <input value={find} onChange={event => setFind(event.target.value)} />
        </label>
        <label>替换为
          <input value={replacement} placeholder="留空移除" onChange={event => setReplacement(event.target.value)}
            aria-invalid={!!empty} aria-describedby={empty ? 'batch-rename-error' : undefined} />
        </label>
      </div>
      {empty && <p id="batch-rename-error" role="alert">「{empty.name}」改名后为空，请输入替换内容。</p>}
      <button className="lib-action primary" disabled={disabled} onClick={rename} aria-live="polite" aria-atomic="true">
        批量改名 {changes.size} 枚
      </button>
    </div>
  )
}
