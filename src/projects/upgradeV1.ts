import { snapshot, type BackupFile } from './backup'
import { inspect, isId } from './inspect'
import { check, fields } from './backupJson'
import { defaultMarkSet, projectColors, type Icon, type Project } from './project'

function maintenance(marked: boolean) {
  return { markSetIds: marked ? [defaultMarkSet.id] : [], tags: [], note: '' }
}

type LegacyBackup = Pick<BackupFile, 'kind' | 'version'> & {
  project: Omit<BackupFile['project'], 'activeMarkSetId' | 'aiInstructions'>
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
type OldProject = Omit<Project, 'icons' | 'history' | 'markSets' | 'activeMarkSetId' | 'aiInstructions'> & {
  icons: OldIcon[]
  history?: {
    current: number
    nodes: { parent: number | null; redo: number | null; icons: OldIcon[] }[]
  }
}

export function upgradeStoredV1(old: OldProject) {
  // 先验证本机特有字段及旧结构，再填默认值。早期项目没有标色、导出设置或历史。
  fields(old, ['id', 'name', 'createdAt', 'updatedAt', 'revision', 'icons', 'codepoints'], '项目',
    ['color', 'sourceId', 'exportSettings', 'history'])
  check(isId(old.id) && (old.sourceId === undefined || isId(old.sourceId)), '项目标识无效。')
  check(old.color === undefined || projectColors.some(color => color.id === old.color), '项目颜色无效。')
  check(Number.isSafeInteger(old.revision) && old.revision > 0, '项目版本无效。')
  check([old.createdAt, old.updatedAt].every(date =>
    Number.isSafeInteger(date) && Number.isFinite(new Date(date).getTime())), '项目日期无效。')
  check(old.exportSettings !== null, '导出设置无效。')
  if (old.history !== undefined) {
    fields(old.history, ['current', 'nodes'], '历史')
    check(Array.isArray(old.history.nodes), '历史记录无效。')
  }
  // 本机历史使用对象引用，同一图标的不同版本不能按身份合并。
  const converted = new Map<OldIcon, Icon>()
  function upgrade(entry: OldIcon) {
    const found = converted.get(entry)
    if (found) return found
    fields(entry, ['id', 'name', 'svg', 'codepoint'], '图标', ['marked', 'graphicId'])
    check(entry.graphicId === undefined || (typeof entry.graphicId === 'string' && entry.graphicId.length), '图形版本无效。')
    const { marked = false, ...rest } = entry
    check(typeof marked === 'boolean', '图标的标记无效。')
    const icon = { ...rest, ...maintenance(marked) }
    converted.set(entry, icon)
    return icon
  }
  // IndexedDB 会保留数组空槽，map 会跳过它们。按位置核对，防止备份写出 null 引用。
  function upgradeIcons(entries: OldIcon[], where: string) {
    check(Array.isArray(entries), where + '的图标列表无效。')
    return Array.from(entries, entry => {
      check(entry, where + '的图标缺失。')
      return upgrade(entry)
    })
  }
  const markSets = [defaultMarkSet]
  const project = {
    ...old, icons: upgradeIcons(old.icons, '项目'), markSets, activeMarkSetId: defaultMarkSet.id,
    history: old.history && {
      current: old.history.current,
      nodes: Array.from(old.history.nodes, (node, i) => {
        check(node, '历史 #' + i + '缺失。')
        fields(node, ['parent', 'redo', 'icons'], '历史 #' + i)
        return { ...node, icons: upgradeIcons(node.icons, '历史 #' + i), markSets }
      }),
    },
  }
  const { drawings } = inspect(snapshot(project), 'local')
  return { project, drawings }
}
