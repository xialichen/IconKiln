import { isPrivateCodepoint } from '../library/addIcon'
import { checkSvgs } from '../svg/check'
import { historyLimit } from './history'
import { createProject, projectColors, type Project } from './project'
import { withProjects } from './storage'
import type { BackupFile } from './backup'
import { BackupIssue, readBackupJson } from './backupJson'
import { migrations } from './backupVersions'

export { BackupIssue }

function check(condition: unknown, issue: string): asserts condition {
  if (!condition) throw new BackupIssue(issue)
}

function fields(value: unknown, keys: string[], where: string) {
  const valid = value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
  check(valid, where + '的字段缺失或不受支持。')
}

function isId(value: unknown) {
  return typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value)
}

function isName(value: unknown) {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

function versionOf(input: unknown) {
  const header = input as { kind?: unknown; version?: unknown } | null
  check(header?.kind !== 'iconkiln.icons', '随包 JSON 请在工作台导入。')
  check(header?.kind === 'iconkiln.project', '无法识别项目备份类型。')
  const { version } = header
  check(typeof version === 'number' && Number.isSafeInteger(version) && version > 0, '备份版本缺失或不受支持。')
  check(version <= migrations.length + 1, '备份版本较高，请使用新版图铸打开。')
  return version
}

function inspect(data: BackupFile) {
  fields(data, ['kind', 'version', 'project', 'icons', 'history'], '项目备份')
  check(data.kind === 'iconkiln.project' && data.version === 1, '无法还原项目快照。')
  fields(data.project, ['sourceId', 'name', 'color', 'exportSettings', 'codepoints', 'order'], '项目')
  const { sourceId, name, color, exportSettings } = data.project
  check(isId(sourceId), '项目来源标识无效。')
  check(isName(name) && projectColors.some(item => item.id === color), '项目名称或颜色无效。')
  const settings = ['scope', 'prefix', 'suffix', 'codepointSuffix']
  if (typeof exportSettings?.perIconClass === 'boolean') settings.push('perIconClass')
  fields(exportSettings, settings, '导出设置')
  const { scope, prefix, suffix, codepointSuffix } = exportSettings
  check(['all', 'selected', 'marked', 'unmarked'].includes(scope) && typeof prefix === 'string'
    && typeof suffix === 'string' && typeof codepointSuffix === 'boolean', '导出设置无效。')
  checkOwnership(data)
  return { data, ...readHistory(data) }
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
    fields(icon, ['id', 'name', 'svg', 'marked', 'codepoint'], where)
    const { name, svg, id, codepoint, marked } = icon
    check(isName(name) && typeof svg === 'string' && typeof marked === 'boolean', where + '无效。')
    check(isId(id) && isPrivateCodepoint(codepoint) && codepoints[codepoint] === id, where + '的码位归属不一致。')
  })
}

function index(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length
}

function readHistory({ history, project, icons }: BackupFile) {
  fields(history, ['current', 'nodes'], '历史')
  const { current, nodes } = history
  check(Array.isArray(nodes) && nodes.length <= historyLimit + 1 && index(current, nodes.length), '历史数量或当前位置无效。')
  const drawings = new Map<string, string>()
  const used = new Set<number>()
  const parents = new Set<number>()
  let entries = 0
  const restored = nodes.map((node, step) => {
    const where = '历史 #' + step
    fields(node, ['parent', 'redo', 'order'], where)
    const { parent, redo, order } = node
    // 父节点必须在本节点之前，全部路径最终都回到唯一起点。
    check(step === 0 ? parent === null : index(parent, step), where + '的父节点无效。')
    if (parent !== null) parents.add(parent)
    check(Array.isArray(order), where + '的图标顺序无效。')
    entries += order.length
    check(entries <= 1_000_000, where + ' 展开后超过 100 万条图标记录。')
    const ids = new Set<string>()
    const names = new Set<string>()
    const state = order.map(i => {
      check(index(i, icons.length), where + '的图标引用无效。')
      const icon = icons[i]
      check(!ids.has(icon.id), where + '有重复的图标身份。')
      check(!names.has(icon.name), where + '有重名图标「' + icon.name + '」。')
      ids.add(icon.id)
      names.add(icon.name)
      used.add(i)
      if (!drawings.has(icon.svg)) drawings.set(icon.svg, where + ' 的「' + icon.name + '」')
      return icon
    })
    return { parent, redo, icons: state }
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

function copyName(name: string, sourceId: string, projects: Project[]) {
  const names = new Set(projects.map(project => project.name))
  if (!names.has(name) && !projects.some(p => p.id === sourceId || p.sourceId === sourceId)) return name
  let copy = name + '（恢复副本）'
  for (let i = 2; names.has(copy); i++) copy = name + '（恢复副本 ' + i + '）'
  return copy
}

// 对比解码后的图标表、顺序和历史引用，无需把每步的 SVG 展开成新字符串。
function checkSame(before: unknown, after: unknown, path = '备份'): void {
  if (before === after) return
  const issue = '迁移前后内容不一致，位置 ' + path + '。'
  if (Array.isArray(before)) {
    check(Array.isArray(after) && after.length === before.length, issue)
    before.forEach((item, i) => checkSame(item, after[i], path + '[' + i + ']'))
    return
  }
  check(before && after && typeof before === 'object' && typeof after === 'object'
    && Object.keys(before).length === Object.keys(after).length, issue)
  for (const [key, value] of Object.entries(before)) {
    check(Object.hasOwn(after, key), issue)
    checkSame(value, (after as Record<string, unknown>)[key], path + '.' + key)
  }
}

function decode(input: unknown, version: number) {
  if (version === 1) return inspect(input as BackupFile)
  const format = migrations[version - 2]
  check(format, '缺少 v' + version + ' 备份格式。')
  try {
    return inspect(format.decode(input))
  } catch (error) {
    if (error instanceof BackupIssue) throw error
    throw new BackupIssue('无法解码 v' + version + ' 备份。')
  }
}

type Progress = (done: number, total: number) => void

async function readFile(file: File, progress: Progress) {
  let input = await readBackupJson(file)
  const version = versionOf(input)
  let snapshot = decode(input, version)
  const { drawings } = snapshot
  const sources = [...drawings.keys()]
  const checked = await checkSvgs(sources, undefined, done => progress(done, sources.length))
  sources.forEach((svg, i) => {
    const result = checked[i]
    if (result && 'svg' in result && result.svg === svg) return
    const reason = result && 'error' in result ? result.error : '无法完整保留库内 SVG。'
    throw new BackupIssue(drawings.get(svg) + '图形有误。' + reason)
  })
  // 来源的图形已逐一检查。每一步都必须保留完全相同的库内 SVG 及其引用。
  for (let from = version; from <= migrations.length; from++) {
    const step = migrations[from - 1]
    try {
      check(step, '缺少转换步骤。')
      input = step.upgrade(structuredClone(input))
      check(versionOf(input) === from + 1, '转换结果版本错误。')
      const next = decode(input, from + 1)
      checkSame(snapshot.data, next.data)
      snapshot = next
    } catch (error) {
      const reason = error instanceof BackupIssue ? error.message : '无法转换项目备份。'
      throw new BackupIssue('从 v' + from + ' 迁移到 v' + (from + 1) + ' 失败。' + reason)
    }
  }
  return snapshot
}

export async function restoreBackup(file: File, progress: Progress) {
  const { data, history } = await readFile(file, progress)
  const { name, color, sourceId, codepoints, exportSettings } = data.project
  // 同一事务内重新核对同名、同源项目，避免两个页面同时恢复时取得相同副本名。
  return withProjects<Project>('readwrite', (store, finish) => {
    const request = store.getAll()
    request.onsuccess = () => {
      const copy = createProject(copyName(name, sourceId, request.result), color)
      const project = {
        ...copy, sourceId, exportSettings, codepoints,
        history, icons: history.nodes[history.current].icons,
      }
      store.add(project)
      finish(project)
    }
  }).catch(error => {
    // 主动中止的事务在 abort 事件中没有 transaction.error。
    if (error === null || error?.name === 'AbortError') {
      throw new BackupIssue('本机写入中断，请重试。')
    }
    throw error
  })
}
