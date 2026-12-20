export class BackupIssue extends Error {}

function parse(text: string, offset = 0) {
  try {
    return JSON.parse(text)
  } catch (error) {
    // 仅取浏览器提供的位置，避免将文件中可能包含的私密片段放进错误提示。
    const at = error instanceof SyntaxError && /position (\d+)/.exec(error.message)
    const where = at ? '，位置 ' + (offset + Number(at[1]) + 1) : ''
    throw new BackupIssue('JSON 语法错误' + where + '。')
  }
}

// JSON.parse 会静默保留同名字段的最后一个值。先逐个识别字符串和对象边界，
// 解码字段名后只在当前对象内查重，完整语法仍由 JSON.parse 检查。
function checkStructure(text: string) {
  const stack: { keys?: Set<string>; items: number }[] = []
  const token = /["{}\[\],]|-?\d[\d.Ee+-]*/g
  const delimiter = /["\\]/g
  const colon = /[\t\n\r ]*:/y
  let total = 0
  let match
  while ((match = token.exec(text))) {
    const [value] = match
    const parent = stack.at(-1)
    const position = match.index + 1
    if (value === '{' || value === '[') {
      if (stack.length >= 16) throw new BackupIssue('JSON 嵌套超过 16 层，位置 ' + position + '。')
      stack.push({ keys: value === '{' ? new Set() : undefined, items: 1 })
      total++
    } else if (value === '}' || value === ']') {
      stack.pop()
    } else if (value === ',') {
      if (parent && ++parent.items > 1_000_000) throw new BackupIssue('JSON 条目过多，位置 ' + position + '。')
      total++
    } else if (value === '"') {
      delimiter.lastIndex = token.lastIndex
      let end
      let unicode = false
      while ((end = delimiter.exec(text)) && end[0] === '\\') {
        if (text[delimiter.lastIndex] === 'u') unicode = true
        delimiter.lastIndex++
      }
      if (!end) throw new BackupIssue('JSON 字符串未闭合，位置 ' + position + '。')
      token.lastIndex = colon.lastIndex = delimiter.lastIndex
      const keys = colon.test(text) && parent?.keys
      if (!keys && !unicode) continue
      const decoded: string = parse(text.slice(match.index, token.lastIndex), match.index)
      if (unicode && /[\ud800-\udfff]/u.test(decoded)) throw new BackupIssue('JSON 的 Unicode 转义无效，位置 ' + position + '。')
      if (keys) {
        if (keys.has(decoded)) throw new BackupIssue('JSON 重复字段「' + decoded.slice(0, 64) + '」，位置 ' + position + '。')
        keys.add(decoded)
      }
    } else if (/[.eE]/.test(value) || !Number.isSafeInteger(Number(value))) {
      // 备份中的版本、码位和下标只使用整数，禁止小数被舍入成有效引用。
      throw new BackupIssue('JSON 数值须为安全整数，位置 ' + position + '。')
    }
    if (total > 5_000_000) throw new BackupIssue('JSON 条目总数过多，位置 ' + position + '。')
  }
}

export const jsonByteLimit = 64 * 1024 * 1024

export async function readJson(file: File, label: string): Promise<unknown> {
  if (file.size > jsonByteLimit) throw new BackupIssue(label + '超过 64 MiB。')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new BackupIssue('无法读取 UTF-8 JSON 文件。')
  }
  checkStructure(text)
  return parse(text)
}
