import { checkSvgs } from '../svg/check'
import { inspect } from './inspect'
import { createProject, type Project } from './project'
import { withProjects } from './storage'
import type { BackupFile } from './backup'
import { BackupIssue, check, readJson } from './backupJson'
import { migrations } from './backupVersions'
import { upgradeV1 } from './upgradeV1'

export { BackupIssue }

function versionOf(input: unknown) {
  const header = input as { kind?: unknown; version?: unknown } | null
  check(header?.kind !== 'iconkiln.icons', '随包 JSON 请在工作台导入。')
  check(header?.kind === 'iconkiln.project', '无法识别项目备份类型。')
  const { version } = header
  check(typeof version === 'number' && Number.isSafeInteger(version) && version > 0, '备份版本缺失或不受支持。')
  check(version <= migrations.length + 2, '备份版本较高，请使用新版图铸打开。')
  return version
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
  if (version === 2) return inspect(input as BackupFile)
  const format = migrations[version - 3]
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
  let input = await readJson(file, 'backup')
  if (versionOf(input) === 1) input = upgradeV1(input)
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
  for (let from = version; from <= migrations.length + 1; from++) {
    const step = migrations[from - 2]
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
        markSets: history.nodes[history.current].markSets, activeMarkSetId: data.project.activeMarkSetId,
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
