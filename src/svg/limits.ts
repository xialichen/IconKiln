// 单份 SVG 的资源预算。先按字节拒绝，再限制解析、路径和绘制开销。
export const limits = {
  bytes: 1024 * 1024,
  milliseconds: 5000,
  depth: 32,
  elements: 4096,
  pathLength: 128 * 1024,
  side: 4096,
  coordinate: 1_000_000,
}
