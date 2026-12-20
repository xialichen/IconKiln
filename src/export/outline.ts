import type { CanvasKit, Path } from 'canvaskit-wasm'
import { Parser } from 'saxen'

type Attributes = Record<string, string>
type Layer = { path: string[]; color: number[] }
type Element = { tag: string; attrs: Attributes; children: Element[] }
type State = { box: number[]; matrix: number[]; style: Attributes; alpha: number }

function length(value: string | undefined, base: number) {
  if (!value) return 0
  return parseFloat(value) * (value.endsWith('%') ? base / 100 : 1)
}

function diagonal(box: number[]) {
  return Math.hypot(box[2], box[3]) / Math.SQRT2
}

function opacity(value: string | undefined) {
  return Math.min(1, Math.max(0, length(value ?? '1', 1)))
}

// 让浏览器按 SVG 同样的 CSS 语法解析色名、十六进制、rgb 和 hsl。
const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!

function color(value: string, style: Attributes) {
  if (value.toLowerCase() === 'currentcolor') value = style.color ?? 'black'
  if (value === 'black' || value.startsWith('url(')) return [0, 0, 0, 255]
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = 'black'
  pixel.fillStyle = value
  pixel.fillRect(0, 0, 1, 1)
  return Array.from(pixel.getImageData(0, 0, 1, 1).data)
}

// 库内 SVG 已把变换参数规范为空格分隔的数字。矩阵按 SVG 的顺序右乘。
function transform(sk: CanvasKit, matrix: number[], value = '') {
  const m = sk.Matrix
  for (const [, op, args] of value.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a, b, c, d, e, f] = args.split(' ').map(Number)
    const radians = a * Math.PI / 180
    switch (op) {
      case 'matrix': matrix = m.multiply(matrix, [a, c, e, b, d, f, 0, 0, 1]); break
      case 'translate': matrix = m.multiply(matrix, m.translated(a, b ?? 0)); break
      case 'scale': matrix = m.multiply(matrix, m.scaled(a, b ?? a)); break
      case 'rotate': matrix = m.multiply(matrix, m.rotated(radians, b, c)); break
      case 'skewX': matrix = m.multiply(matrix, m.skewed(Math.tan(radians), 0)); break
      case 'skewY': matrix = m.multiply(matrix, m.skewed(0, Math.tan(radians))); break
    }
  }
  return matrix
}

// 库内 SVG 的引用已检查过循环和展开上限。先收集定义，只在 use 处绘制引用。
function visitShapes(sk: CanvasKit, svg: string, draw: (element: Element, state: State) => void) {
  const ids = new Map<string, Element>()
  const stack: Element[] = []
  let root!: Element
  const parser = new Parser()
  parser.on('openTag', (tag, get) => {
    const attrs = get()
    const node = { tag, attrs, children: [] }
    if (!stack.length) root = node
    else stack.at(-1)!.children.push(node)
    stack.push(node)
    if (attrs.id) ids.set('#' + attrs.id, node)
  })
  parser.on('closeTag', () => { stack.pop() })
  parser.parse(svg)
  const viewport = root.attrs.viewBox.split(' ').map(Number)
  const m = sk.Matrix

  function visit(node: Element, parent: State, use?: Attributes) {
    const { tag, attrs, children } = node
    if (['defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'text'].includes(tag)) return
    const alpha = parent.alpha * opacity(attrs.opacity)
    if (alpha === 0) return
    const style = { ...parent.style, ...attrs }
    let matrix = transform(sk, parent.matrix, attrs.transform)
    let box = parent.box
    if (tag === 'use') {
      matrix = m.multiply(matrix, m.translated(length(attrs.x, box[2]), length(attrs.y, box[3])))
      visit(ids.get(attrs.href)!, { matrix, box, style, alpha }, attrs)
      return
    }
    if (tag === 'svg' && node !== root) {
      const w = length(use?.width ?? attrs.width ?? '100%', box[2])
      const h = length(use?.height ?? attrs.height ?? '100%', box[3])
      box = attrs.viewBox.split(' ').map(Number)
      const scale = Math.min(w / box[2], h / box[3])
      matrix = m.multiply(matrix, m.translated(w / 2, h / 2), m.scaled(scale, scale),
        m.translated(-box[0] - box[2] / 2, -box[1] - box[3] / 2))
    }
    const state = { matrix, box, style, alpha }
    if (tag === 'svg' || tag === 'g') {
      for (const child of children) visit(child, state)
    } else draw(node, state)
  }

  visit(root, { box: viewport, matrix: m.identity(), style: {}, alpha: 1 })
  return viewport
}

function geometry(sk: CanvasKit, tag: string, attrs: Attributes, box: number[]): Path | null {
  if (tag === 'path') return sk.Path.MakeFromSVGString(attrs.d)
  const builder = new sk.PathBuilder()
  const x = (key: string) => length(attrs[key], box[2])
  const y = (key: string) => length(attrs[key], box[3])
  try {
    if (tag === 'circle') builder.addCircle(x('cx'), y('cy'), length(attrs.r, diagonal(box)))
    if (tag === 'ellipse') {
      const rx = x('rx'), ry = y('ry')
      builder.addOval(sk.XYWHRect(x('cx') - rx, y('cy') - ry, 2 * rx, 2 * ry))
    }
    if (tag === 'rect') {
      const width = x('width'), height = y('height')
      const rect = sk.XYWHRect(x('x'), y('y'), width, height)
      if (attrs.rx || attrs.ry) {
        const rx = attrs.rx ? x('rx') : y('ry')
        const ry = attrs.ry ? y('ry') : x('rx')
        builder.addRRect(sk.RRectXY(rect, Math.min(rx, width / 2), Math.min(ry, height / 2)))
      } else builder.addRect(rect)
    }
    if (tag === 'line') builder.moveTo(x('x1'), y('y1')).lineTo(x('x2'), y('y2'))
    if (tag === 'polygon' || tag === 'polyline') builder.addPolygon(attrs.points.split(' ').map(Number), tag === 'polygon')
    return builder.detach()
  } finally {
    builder.delete()
  }
}

function stroke(sk: CanvasKit, path: Path, style: Attributes, width: number) {
  const cap = style['stroke-linecap']
  const join = style['stroke-linejoin']
  const outline = path.makeStroked({
    width,
    cap: cap === 'round' ? sk.StrokeCap.Round : cap === 'square' ? sk.StrokeCap.Square : sk.StrokeCap.Butt,
    join: join === 'round' ? sk.StrokeJoin.Round : join === 'bevel' ? sk.StrokeJoin.Bevel : sk.StrokeJoin.Miter,
    miter_limit: +(style['stroke-miterlimit'] ?? 4),
  })
  if (!outline) throw new Error('无法展开描边')
  return outline
}

function transformed(sk: CanvasKit, path: Path, matrix: number[]) {
  const builder = new sk.PathBuilder()
  try {
    builder.addPath(path, matrix)
    return builder.detach()
  } finally {
    builder.delete()
  }
}

// 布尔运算已拆开交点，返回按奇偶填充的轮廓。两个轮廓接触时，
// makeAsWinding 可能把孔洞当作外轮廓。直接沿边检查实心一侧，交给字体笔统一绕向。
function windingPath(sk: CanvasKit, shape: Path) {
  const parts = shape.toSVGString().match(/M[^M]+/g) ?? []
  if (parts.length < 2) return parts
  const paths = ['', '']
  const it = new sk.ContourMeasureIter(shape, true, 1)
  try {
    for (const part of parts) {
      const edge = it.next()
      if (!edge) throw new Error('无法读取轮廓')
      try {
        const size = edge.length()
        const delta = size * 0.00001
        // 在拐角或接触点，两侧可能同为实心或空白。换一段边再判断。
        let reverse = false
        for (const fraction of [0.37, 0.61, 0.83, 0.13]) {
          const [x, y, dx, dy] = edge.getPosTan(size * fraction)
          const right = shape.contains(x + dy * delta, y - dx * delta)
          const left = shape.contains(x - dy * delta, y + dx * delta)
          if (left === right) continue
          reverse = right
          break
        }
        paths[reverse ? 1 : 0] += part
      } finally {
        edge.delete()
      }
    }
    return paths
  } finally {
    it.delete()
  }
}

export function outline(sk: CanvasKit, svg: string) {
  const empty = new sk.Path()
  let union = new sk.Path()
  const layers: Layer[] = []
  function drawShape({ tag, attrs }: Element, { box, matrix, style, alpha }: State) {
    function draw(shape: Path, paint: 'fill' | 'stroke') {
      const rgba = color(style[paint] ?? 'black', style)
      rgba[3] = Math.round(rgba[3] * alpha * opacity(style[paint + '-opacity']))
      if (!rgba[3]) return
      const moved = transformed(sk, shape, matrix)
      try {
        if (paint === 'fill' && style['fill-rule'] === 'evenodd') moved.setFillType(sk.FillType.EvenOdd)
        const layer = sk.Path.MakeFromOp(empty, moved, sk.PathOp.Union)
        if (!layer) throw new Error('无法转换填充规则')
        try {
          const merged = union.isEmpty() ? layer.copy() : sk.Path.MakeFromOp(union, layer, sk.PathOp.Union)
          if (!merged) throw new Error('无法合并轮廓')
          union.delete()
          union = merged
          layers.push({ path: windingPath(sk, layer), color: rgba })
        } finally {
          layer.delete()
        }
      } finally {
        moved.delete()
      }
    }
    const path = geometry(sk, tag, attrs, box)
    if (!path) throw new Error('无法生成轮廓')
    try {
      if (path.isEmpty()) return
      if (style.fill !== 'none' && tag !== 'line') draw(path, 'fill')
      const width = length(style['stroke-width'] ?? '1', diagonal(box))
      if (style.stroke && style.stroke !== 'none' && width > 0) {
        const expanded = stroke(sk, path, style, width)
        try {
          draw(expanded, 'stroke')
        } finally {
          expanded.delete()
        }
      }
    } finally {
      path.delete()
    }
  }
  try {
    const box = visitShapes(sk, svg, drawShape)
    const colored = layers.some(({ color: [r, g, b, a] }) => r || g || b || a !== 255)
    const path = layers.length === 1 ? layers[0].path : windingPath(sk, union)
    return { box, path, layers: colored ? layers : [] }
  } finally {
    union.delete()
    empty.delete()
  }
}
