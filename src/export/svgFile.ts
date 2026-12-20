import type { ExportSettings, Icon } from '../projects/project'

// 固定为 ZIP 根目录下的单个文件名，同时避开 Windows 设备名。
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i
const encoder = new TextEncoder()

function clean(text: string) {
  return text.normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, '_')
}

function shorten(text: string, bytes: number) {
  return text.slice(0, encoder.encodeInto(text, new Uint8Array(bytes)).read)
}

function svgFile(name: string, codepoint: number, settings: ExportSettings) {
  // 码位和扩展名都是 ASCII。先为后缀留出空间，名称至少能放下一个字符及设备名保护符。
  const ending = settings.codepointSuffix ? '-U0x' + codepoint.toString(16).toUpperCase() + '.svg' : '.svg'
  const budget = 255 - ending.length
  const suffix = clean(settings.suffix)
  const { read, written } = encoder.encodeInto(suffix, new Uint8Array(budget - 5))
  const tail = suffix.slice(0, read)
  const base = clean(settings.prefix + name).replace(/^[. ]+/, '') || 'icon'
  let stem = shorten(base, budget - written)
  if (reserved.test(stem + tail)) stem = shorten('_' + stem, budget - written)
  return (stem + tail).normalize('NFC') + ending
}

export type SvgEntry = Pick<Icon, 'name' | 'svg' | 'codepoint'> & { file: string }

export function planSvg(icons: Icon[], settings: ExportSettings) {
  const paths = new Map<string, string>()
  const folded = new Map<string, string>()
  const conflicts: string[] = []
  const caseConflicts: string[] = []
  const entries = icons.map(({ name, svg, codepoint }): SvgEntry => {
    const file = svgFile(name, codepoint, settings)
    const previous = paths.get(file)
    if (previous !== undefined) conflicts.push('「' + previous + '」和「' + name + '」均为 ' + file)
    else {
      paths.set(file, name)
      const key = file.toUpperCase()
      const similar = folded.get(key)
      if (similar) caseConflicts.push(similar + ' 和 ' + file)
      else folded.set(key, file)
    }
    return { name, svg, codepoint, file }
  })
  return { entries, conflicts, caseConflicts }
}
