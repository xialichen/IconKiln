import type { CanvasKit, Path } from 'canvaskit-wasm'
import { Parser } from 'saxen'

// 输入为图标管理器检查、归一化后的库内 SVG。几何值已经换算为用户单位。
function geometry(sk: CanvasKit, tag: string, attrs: Record<string, string>): Path | null {
  if (tag === 'path') return sk.Path.MakeFromSVGString(attrs.d)
  const builder = new sk.PathBuilder()
  const { x = 0, y = 0, width, height, cx = 0, cy = 0, r, rx, ry } = attrs
  try {
    if (tag === 'circle') builder.addCircle(+cx, +cy, +r)
    if (tag === 'ellipse') builder.addOval(sk.XYWHRect(+cx - +rx, +cy - +ry, 2 * +rx, 2 * +ry))
    if (tag === 'rect') {
      const rect = sk.XYWHRect(+x, +y, +width, +height)
      if (rx || ry) builder.addRRect(sk.RRectXY(rect, Math.min(+(rx ?? ry), +width / 2), Math.min(+(ry ?? rx), +height / 2)))
      else builder.addRect(rect)
    }
    if (tag === 'polygon' || tag === 'polyline') builder.addPolygon(attrs.points.split(/[,\s]+/).map(Number), true)
    return builder.detach()
  } finally {
    builder.delete()
  }
}

export function outline(sk: CanvasKit, svg: string) {
  let box: number[] = []
  const paths: string[] = []
  const fills: string[] = []
  const parser = new Parser()
  parser.on('openTag', (tag, get) => {
    const attrs = get()
    const fill = attrs.fill ?? fills.at(-1) ?? 'black'
    fills.push(fill)
    if (tag === 'svg') box = attrs.viewBox.split(/[,\s]+/).map(Number)
    if (tag === 'svg' || tag === 'g' || fill === 'none') return
    const path = geometry(sk, tag, attrs)
    if (!path) throw new Error('无法生成轮廓')
    try {
      if (!path.isEmpty()) paths.push(path.toSVGString())
    } finally {
      path.delete()
    }
  })
  parser.on('closeTag', () => { fills.pop() })
  parser.parse(svg)
  return { box, path: paths.join(' ') }
}
