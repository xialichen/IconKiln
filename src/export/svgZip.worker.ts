import { archive } from './archive'
import type { SvgEntry } from './svgFile'

self.onmessage = ({ data }: MessageEvent<{ entries: SvgEntry[]; format: 'svg' | 'both' }>) => {
  const bytes = archive(data.entries, data.format)
  self.postMessage(bytes, { transfer: [bytes.buffer] })
}
