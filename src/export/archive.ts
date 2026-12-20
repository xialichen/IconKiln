import { strToU8, zipSync } from 'fflate'
import type { SvgEntry } from './svgFile'

export function archive(entries: SvgEntry[], format: 'svg' | 'font' | 'both', fonts: Record<string, Uint8Array> = {}) {
  const files: Record<string, Uint8Array> = {}
  const icons = entries.map(({ name, codepoint, svg, file }) => {
    if (format === 'font') return { name, codepoint, svg }
    const path = format === 'both' ? 'svg/' + file : file
    files[path] = strToU8(svg)
    return { name, codepoint, svg, file: path }
  })
  for (const [file, data] of Object.entries(fonts)) {
    files[format === 'both' ? 'font/' + file : file] = data
  }
  files['icons.json'] = strToU8(JSON.stringify({ kind: 'iconkiln.icons', version: 1, icons }))
  return zipSync(files)
}
