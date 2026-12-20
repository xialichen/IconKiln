import { strToU8, zipSync } from 'fflate'
import type { SvgEntry } from './svgFile'

self.onmessage = ({ data: icons }: MessageEvent<SvgEntry[]>) => {
  const files = Object.fromEntries(icons.map(({ file, svg }) => [file, strToU8(svg)]))
  files['icons.json'] = strToU8(JSON.stringify({ kind: 'iconkiln.icons', version: 1, icons }))
  const bytes = zipSync(files)
  self.postMessage(bytes, { transfer: [bytes.buffer] })
}
