import { archive, type SvgZipFormat } from './archive'
import type { SvgEntry } from './svgFile'

self.onmessage = ({ data }: MessageEvent<{ entries: SvgEntry[]; format: SvgZipFormat }>) => {
  const bytes = archive(data.entries, data.format)
  self.postMessage(bytes, { transfer: [bytes.buffer] })
}
