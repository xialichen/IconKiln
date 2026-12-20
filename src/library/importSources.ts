import { BackupIssue, deliveryByteLimit, readJson } from '../projects/backupJson'
import { checkSources } from '../svg/check'
import type { ImportItem } from './addIcon'

export function fileName(file: File) {
  return file.name.replace(/\.svg$/i, '').trim() || 'icon'
}

type Source = { source: string; name: string } & (
  { input: File | string; packaged?: boolean } | { error: string }
)

export type ImportResult = ImportItem & { packaged?: boolean }

// 只看第一个非空白字符，文件名和 MIME 类型不能决定导入入口。
async function isJson(file: File, signal: AbortSignal) {
  const chunk = 64 * 1024
  for (let start = 0; start < Math.min(file.size, deliveryByteLimit) && !signal.aborted; start += chunk) {
    const prefix = (await file.slice(start, start + chunk).text()).trimStart()
    if (prefix) return prefix.startsWith('{') || prefix.startsWith('[')
  }
  return false
}

async function readFile(file: File, signal: AbortSignal): Promise<Source[]> {
  if (!await isJson(file, signal)) return [{ source: file.name, name: fileName(file), input: file }]
  const data = await readJson(file, 'delivery') as { kind?: unknown; version?: unknown; icons?: unknown }
  if (data.kind === 'iconkiln.project') throw new BackupIssue('这是项目备份，请在项目列表选择「恢复项目」。')
  if (data.kind !== 'iconkiln.icons') throw new BackupIssue('无法识别文件类型，请选择随包 icons.json。')
  if (typeof data.version === 'number' && data.version > 1) throw new BackupIssue('随包 JSON 版本较高，请使用新版图铸。')
  if (data.version !== 1) throw new BackupIssue('随包 JSON 版本缺失或不受支持，请重新导出。')
  if (!Array.isArray(data.icons) || !data.icons.length) throw new BackupIssue('图标列表为空或损坏，请重新导出。')
  return data.icons.map((icon, index) => {
    if (typeof icon?.name !== 'string' || !icon.name || icon.name !== icon.name.trim()) {
      return { source: file.name + ' · 第 ' + (index + 1) + ' 项', name: '', error: '请检查图标名称。' }
    }
    const name: string = icon.name
    const source = file.name + ' · ' + name
    if (typeof icon.svg !== 'string') return { source, name, error: '请提供图标的 SVG 源码。' }
    // 码位和文件名只描述来源，绝不传给当前项目的入库计划。
    return { source, name, input: icon.svg, packaged: true }
  })
}

export async function checkImport(
  inputs: (File | string)[], signal: AbortSignal, progress: (done: number, total: number) => void,
  replacing: boolean,
): Promise<ImportResult[]> {
  const sources: Source[] = []
  for (const input of inputs) {
    if (signal.aborted) return []
    if (typeof input === 'string') sources.push({ source: 'SVG 源码', name: 'icon', input })
    else if (replacing) sources.push({ source: input.name, name: fileName(input), input })
    else {
      try {
        const group = await readFile(input, signal)
        for (const entry of group) sources.push(entry)
      } catch (error) {
        const reason = error instanceof BackupIssue ? error.message : '无法读取文件，请重试。'
        sources.push({ source: input.name, name: '', error: reason })
      }
    }
  }
  const drawings = sources.flatMap(entry => 'input' in entry ? [entry.input] : [])
  progress(0, drawings.length)
  const checked = await checkSources(drawings, signal, done => progress(done, drawings.length))
  if (signal.aborted) return []
  let next = 0
  return sources.flatMap<ImportResult>(entry => {
    if ('error' in entry) return entry
    const { source, name, packaged } = entry
    const group = checked[next++]
    if (packaged && group.length !== 1) {
      return { source, name, error: '随包 JSON 每项只能对应单枚图标，请拆分后再导入。' }
    }
    return group.map(result => ({
      ...result,
      packaged,
      name: packaged ? name : result.symbol || name,
      source: !packaged && result.symbol ? source + ' · ' + result.symbol : source,
    }))
  })
}
