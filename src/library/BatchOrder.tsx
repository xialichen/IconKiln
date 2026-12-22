import { ArrowDownAZ, ArrowUpDown } from 'lucide-react'
import type { Icon, Project } from '../projects/project'

const names = new Intl.Collator('zh-CN', { numeric: true })

function byName(a: Icon, b: Icon) {
  return names.compare(a.name, b.name)
}

export function BatchOrder({ project, targets, onEdit }: {
  project: Project
  targets: Icon[]
  onEdit?: (next: Project) => void
}) {
  const sorted = targets.every((icon, i) => !i || byName(targets[i - 1], icon) <= 0)

  function reorder(ordered: Icon[]) {
    // 只在目标原有的位置回填，沿用同一枚图标及其图形版本。
    const affected = new Set(targets)
    let index = 0
    const icons = project.icons.map(icon => affected.has(icon) ? ordered[index++] : icon)
    onEdit?.({ ...project, icons })
  }

  return (
    <div className="batch-order" role="group" aria-label="图标顺序">
      <button className="lib-action" disabled={!onEdit || sorted} onClick={() => reorder(targets.toSorted(byName))}>
        <ArrowDownAZ size={15} aria-hidden />按名称排序
      </button>
      <button className="lib-action" disabled={!onEdit || targets.length < 2} onClick={() => reorder(targets.toReversed())}>
        <ArrowUpDown size={15} aria-hidden />反转顺序
      </button>
    </div>
  )
}
