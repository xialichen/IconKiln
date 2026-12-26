import { isPrivateCodepoint } from '../library/addIcon'
import type { BackupFile } from './backup'
import { checkSvgs } from '../svg/check'
import { BackupIssue, check, fields, checkHistoryBudget } from './backupJson'
import { historyLimit } from './history'
import { defaultMarkSet, projectColors, type MarkSet } from './project'

export function isId(value: unknown) {
  return typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value)
}

function isName(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

export function inspect(data: BackupFile, source: 'backup' | 'local') {
  fields(data, ['kind', 'version', 'project', 'icons', 'history'], '项目备份')
  check(data.kind === 'iconkiln.project' && data.version === 2, '无法还原项目快照。')
  fields(data.project, ['sourceId', 'name', 'color', 'exportSettings', 'codepoints', 'order', 'activeMarkSetId'],
    '项目', ['aiInstructions'])
  const { sourceId, name, color, exportSettings, aiInstructions } = data.project
  check(isId(sourceId), '项目来源标识无效。')
  check(isName(name) && projectColors.some(item => item.id === color), '项目名称或颜色无效。')
  check(aiInstructions === undefined || (typeof aiInstructions === 'string' && aiInstructions.trim()),
    '项目 AI 指令无效。')
  const settings = ['scope', 'prefix', 'suffix', 'codepointSuffix']
  if (typeof exportSettings?.perIconClass === 'boolean') settings.push('perIconClass')
  fields(exportSettings, settings, '导出设置')
  const { scope, prefix, suffix, codepointSuffix } = exportSettings
  check(['all', 'selected', 'marked', 'unmarked'].includes(scope) && typeof prefix === 'string'
    && typeof suffix === 'string' && typeof codepointSuffix === 'boolean', '导出设置无效。')
  checkOwnership(data)
  return { data, ...readHistory(data, source) }
}

export async function verifyDrawings(drawings: Map<string, string>, progress?: (done: number, total: number) => void) {
  const sources = [...drawings.keys()]
  const checked = await checkSvgs(sources, undefined, done => progress?.(done, sources.length))
  sources.forEach((svg, i) => {
    const result = checked[i]
    if (result && 'svg' in result && result.svg === svg) return
    const reason = result && 'error' in result ? result.error : '无法完整保留库内 SVG。'
    throw new BackupIssue(drawings.get(svg) + '图形有误。' + reason)
  })
}

function checkOwnership({ icons, project: { codepoints } }: BackupFile) {
  check(codepoints && typeof codepoints === 'object' && !Array.isArray(codepoints), '码位记录无效。')
  const owners = new Set<string>()
  for (const [key, id] of Object.entries(codepoints)) {
    const cp = Number(key)
    check(String(cp) === key && isPrivateCodepoint(cp) && isId(id) && !owners.has(id), '码位记录无效或重复。')
    owners.add(id)
  }
  check(Array.isArray(icons), '缺少图标表。')
  icons.forEach((icon, i) => {
    const where = '图标表第 ' + (i + 1) + ' 项'
    fields(icon, ['id', 'name', 'svg', 'markSetIds', 'codepoint', 'tags', 'note'], where)
    const { name, svg, id, codepoint } = icon
    check(isName(name) && typeof svg === 'string', where + '无效。')
    check(Array.isArray(icon.tags) && icon.tags.every(isName) &&
      new Set(icon.tags).size === icon.tags.length, where + '的标签无效或重复。')
    check(typeof icon.note === 'string', where + '的备注无效。')
    check(Array.isArray(icon.markSetIds) && new Set(icon.markSetIds).size === icon.markSetIds.length,
      where + '的标记无效或重复。')
    check(isId(id) && isPrivateCodepoint(codepoint) && codepoints[codepoint] === id, where + '的码位归属不一致。')
  })
}

function index(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length
}

function checkMarkSets(sets: MarkSet[], where: string) {
  check(Array.isArray(sets) && sets.length, where + '缺少标记集。')
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const set of sets) {
    fields(set, ['id', 'name'], where + '的标记集')
    check((set.id === defaultMarkSet.id || isId(set.id)) && !ids.has(set.id) &&
      isName(set.name) && !names.has(set.name), where + '的标记集无效或重复。')
    ids.add(set.id)
    names.add(set.name)
  }
  return ids
}

function readHistory({ history, project, icons }: BackupFile, source: 'backup' | 'local') {
  fields(history, ['current', 'nodes'], '历史')
  const { current, nodes } = history
  check(Array.isArray(nodes) && nodes.length <= historyLimit + 1 && index(current, nodes.length), '历史数量或当前位置无效。')
  const drawings = new Map<string, string>()
  const used = new Set<number>()
  const parents = new Set<number>()
  if (source === 'backup') checkHistoryBudget(nodes.map(node => node?.order))
  const restored = nodes.map((node, step) => {
    const where = '历史 #' + step
    fields(node, ['parent', 'redo', 'order', 'markSets'], where)
    const { parent, redo, order } = node
    const sets = checkMarkSets(node.markSets, where)
    if (step === current) check(sets.has(project.activeMarkSetId), '当前标记集不存在。')
    // 父节点必须在本节点之前，全部路径最终都回到唯一起点。
    check(step === 0 ? parent === null : index(parent, step), where + '的父节点无效。')
    if (parent !== null) parents.add(parent)
    const ids = new Set<string>()
    const names = new Set<string>()
    check(Array.isArray(order), where + '的图标顺序无效。')
    const state = order.map(i => {
      check(index(i, icons.length), where + '的图标引用无效。')
      const icon = icons[i]
      check(icon.markSetIds.every(id => sets.has(id)), where + '中「' + icon.name + '」的标记集不存在。')
      check(!ids.has(icon.id), where + '有重复的图标身份。')
      check(!names.has(icon.name), where + '有重名图标「' + icon.name + '」。')
      ids.add(icon.id)
      names.add(icon.name)
      used.add(i)
      if (!drawings.has(icon.svg)) drawings.set(icon.svg, where + ' 的「' + icon.name + '」')
      return icon
    })
    return { parent, redo, icons: state, markSets: node.markSets }
  })
  restored.forEach(({ redo }, step) => {
    check(redo === null ? !parents.has(step) : index(redo, nodes.length) && nodes[redo].parent === step,
      '历史 #' + step + '的重做分支无效。')
  })
  check(used.size === icons.length, '图标表存在未引用的图标。')
  const order = nodes[current].order
  check(Array.isArray(project.order) && order.length === project.order.length
    && order.every((entry, i) => entry === project.order[i]), '历史当前位置与当前图标库不一致。')
  // 切换历史时，每个祖先都会记住通往当前位置的分支。
  let child = current
  while (child > 0) {
    const parent = nodes[child].parent!
    check(nodes[parent].redo === child, '历史 #' + parent + '的重做分支与当前位置不一致。')
    child = parent
  }
  return { history: { current, nodes: restored }, drawings }
}
