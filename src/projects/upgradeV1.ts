import { snapshot, type BackupFile } from './backup'
import { inspect } from './inspect'
import { check, fields } from './backupJson'
import { defaultMarkSet, type Icon, type Project } from './project'

function maintenance(marked: boolean) {
  return { markSetIds: marked ? [defaultMarkSet.id] : [], tags: [], note: '' }
}

type LegacyBackup = Pick<BackupFile, 'kind' | 'version'> & {
  project: Omit<BackupFile['project'], 'activeMarkSetId'>
  icons: (Pick<BackupFile['icons'][number], 'id' | 'name' | 'codepoint' | 'svg'> & { marked: boolean })[]
  history: {
    current: number
    nodes: Omit<BackupFile['history']['nodes'][number], 'markSets'>[]
  }
}

export function upgradeV1(input: unknown): BackupFile {
  const { project, icons, history, ...header } = input as LegacyBackup
  // 先核对改动的旧字段，防止把无效标记或混入的新版字段静默替换为空值。
  // 其余字段原样传给同一套码位、历史、SVG 检查。
  fields(project, ['sourceId', 'name', 'color', 'exportSettings', 'codepoints', 'order'], '项目')
  fields(history, ['current', 'nodes'], '历史')
  check(Array.isArray(history.nodes), '历史记录无效。')
  check(Array.isArray(icons), '缺少图标表。')
  return {
    ...header, version: 2,
    project: { ...project, activeMarkSetId: defaultMarkSet.id },
    icons: icons.map((entry, i) => {
      const where = '图标表第 ' + (i + 1) + ' 项'
      fields(entry, ['id', 'name', 'svg', 'marked', 'codepoint'], where)
      const { marked, ...icon } = entry
      check(typeof marked === 'boolean', where + '的标记无效。')
      return { ...icon, ...maintenance(marked) }
    }),
    history: {
      ...history,
      nodes: history.nodes.map((node, i) => {
        fields(node, ['parent', 'redo', 'order'], '历史 #' + i)
        return { ...node, markSets: [defaultMarkSet] }
      }),
    },
  }
}

type OldIcon = Pick<Icon, 'id' | 'name' | 'codepoint' | 'svg' | 'graphicId'> & { marked?: boolean }
type OldProject = Omit<Project, 'icons' | 'history' | 'markSets' | 'activeMarkSetId'> & {
  icons: OldIcon[]
  history?: {
    current: number
    nodes: { parent: number | null; redo: number | null; icons: OldIcon[] }[]
  }
}

export function upgradeStoredV1(old: OldProject): Project {
  // 本机历史使用对象引用，同一图标的不同版本不能按身份合并。
  const converted = new Map<OldIcon, Icon>()
  function upgrade(entry: OldIcon) {
    const found = converted.get(entry)
    if (found) return found
    const { marked = false, ...rest } = entry
    check(typeof marked === 'boolean', '图标的标记无效。')
    const icon = { ...rest, ...maintenance(marked) }
    converted.set(entry, icon)
    return icon
  }
  const markSets = [defaultMarkSet]
  const project = {
    ...old, icons: old.icons.map(upgrade), markSets, activeMarkSetId: defaultMarkSet.id,
    history: old.history && {
      current: old.history.current,
      nodes: old.history.nodes.map(node => ({ ...node, icons: node.icons.map(upgrade), markSets })),
    },
  }
  inspect(snapshot(project))
  return project
}
