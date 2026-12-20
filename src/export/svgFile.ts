import type { Icon } from '../projects/project'

// 固定为 ZIP 根目录下的单个文件名，同时避开 Windows 设备名。
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i
const encoder = new TextEncoder()

function svgFile(name: string) {
  const clean = name.normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, '_')
    .replace(/^[. ]+/, '') || 'icon'
  const base = reserved.test(clean) ? '_' + clean : clean
  // 为 .svg 预留 4 字节，不截断 UTF-8 字符。
  const { read } = encoder.encodeInto(base, new Uint8Array(251))
  return base.slice(0, read) + '.svg'
}

export type SvgEntry = Pick<Icon, 'name' | 'svg' | 'codepoint'> & { file: string }

export function planSvg(icons: Icon[]) {
  const paths = new Map<string, string>()
  const conflicts: string[] = []
  const entries = icons.map(({ name, svg, codepoint }): SvgEntry => {
    const file = svgFile(name)
    const previous = paths.get(file)
    if (previous !== undefined) conflicts.push('「' + previous + '」和「' + name + '」均为 ' + file)
    else paths.set(file, name)
    return { name, svg, codepoint, file }
  })
  return { entries, conflicts }
}
