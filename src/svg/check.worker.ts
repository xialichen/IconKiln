import { normalize, SvgIssue } from './normalize'

self.onmessage = async ({ data }: MessageEvent<File | string>) => {
  try {
    const source = typeof data === 'string' ? data : new TextDecoder('utf-8', { fatal: true }).decode(await data.arrayBuffer())
    self.postMessage({ svg: normalize(source) })
  } catch (error) {
    self.postMessage({ error: error instanceof SvgIssue ? error.message : '请检查 SVG 结构并使用 UTF-8 编码。' })
  }
}
