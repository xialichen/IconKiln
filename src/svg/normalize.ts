import { generate, lexer, parse } from 'css-tree'
import { Parser } from 'saxen'
import { validPath } from './path'
import { limits } from './limits'

export class SvgIssue extends Error {}

function damaged(): never {
  throw new SvgIssue('SVG 结构损坏，请检查标签、属性和尺寸。')
}

function unsupported(): never {
  throw new SvgIssue('含有暂不支持的元素或属性，请导出为独立的基础图形。')
}

function reference(): never {
  throw new SvgIssue('无法使用图形引用，请把依赖转成独立图形。')
}

function styleIssue(): never {
  throw new SvgIssue('无法使用这份样式，请用填充或描边属性直接指定颜色。')
}

const shapes: Record<string, string[]> = {
  svg: ['width', 'height', 'viewBox'],
  g: [], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'], polygon: ['points'], polyline: ['points'], path: ['d'],
}
const paint = new Set([
  'color', 'fill', 'fill-rule', 'fill-opacity', 'opacity', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-linejoin', 'stroke-linecap', 'stroke-miterlimit',
])

function presentation(property: string, value: string) {
  if (value.length > 256) styleIssue()
  if (/url\s*\(/i.test(value)) reference()
  if (!paint.has(property) || !/^[#\w.,%+\-()\s]+$/.test(value)) styleIssue()
  if (value.includes('(') && !/^(?:rgb|hsl)a?\([\d.,%+\-\s]+\)$/i.test(value)) styleIssue()
  if (lexer.matchProperty(property, value).error) styleIssue()
  return value
}

function applyStyle(text: string, output: Map<string, string>) {
  if (text.length > 4096) styleIssue()
  const styles = parse(text, { context: 'declarationList', onParseError: styleIssue })
  if (styles.type !== 'DeclarationList') styleIssue()
  for (const node of styles.children) {
    if (node.type !== 'Declaration' || node.important || node.value.type === 'Raw') styleIssue()
    const key = node.property.toLowerCase()
    output.set(key, presentation(key, generate(node.value)))
  }
}

function numbers(value: string) {
  const values = value.split(/\s*,\s*|\s+/)
  if (values.some(number => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(number) || !Number.isFinite(+number))) damaged()
  const result = values.map(Number)
  if (result.some(number => Math.abs(number) > limits.coordinate)) damaged()
  return result
}

function geometry(key: string, value: string) {
  if (key === 'd') {
    if (!validPath(value)) throw new SvgIssue('路径损坏，请检查 d 属性中的命令和坐标。')
    return value
  }
  if (key === 'points') {
    const points = numbers(value)
    if (points.length % 2 !== 0) damaged()
    return points.join(' ')
  }
  if (key === 'viewBox') {
    const box = numbers(value)
    if (box.length !== 4 || box[2] <= 0 || box[3] <= 0) damaged()
    return box.join(' ')
  }
  const lengths = numbers(value.replace(/px$/, ''))
  if (lengths.length !== 1 || (/^(width|height|r|rx|ry)$/.test(key) && lengths[0] < 0)) damaged()
  return String(lengths[0])
}

function attributes(tag: string, attrs: Record<string, string>) {
  const output = new Map<string, string>()
  for (const [key, raw] of Object.entries(attrs)) {
    const value = raw.trim()
    if (key === 'id' || key === 'style') continue
    if (key === 'xmlns' && tag === 'svg' && value === 'http://www.w3.org/2000/svg') continue
    if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') continue
    if (key === 'href' || key === 'xlink:href' || /url\s*\(/i.test(value)) reference()
    if (paint.has(key)) output.set(key, presentation(key, value))
    else if (shapes[tag].includes(key)) output.set(key, geometry(key, value))
    else unsupported()
  }
  if (attrs.style) applyStyle(attrs.style, output)
  if (tag === 'svg') {
    if (['width', 'height'].some(key => Number(output.get(key)) > limits.side)) {
      throw new SvgIssue('画布尺寸超限，请将宽和高缩小至 4096 像素以内。')
    }
    output.set('xmlns', 'http://www.w3.org/2000/svg')
    if (!output.has('viewBox')) {
      const width = output.get('width') ?? '300'
      const height = output.get('height') ?? '150'
      output.set('viewBox', geometry('viewBox', '0 0 ' + width + ' ' + height))
    }
  }
  return Array.from(output, ([key, value]) => ' ' + key + '="' + value + '"').join('')
}

// 不把原文拼进页面。只从允许的几何和绘制属性重建 SVG，引用留待能解析完整依赖时支持。
export function normalize(source: string) {
  const parser = new Parser()
  const parts: string[] = []
  const stack: string[] = []
  let elements = 0
  let pathLength = 0
  parser.on('error', damaged).on('warn', damaged)
  parser.on('attention', unsupported).on('cdata', unsupported)
  parser.on('question', value => {
    if (!/^<\?xml\s/.test(value) || parts.length) unsupported()
  })
  parser.on('text', value => { if (value.trim()) damaged() })
  parser.on('openTag', (tag, get) => {
    if (stack.length >= limits.depth) throw new SvgIssue('嵌套过深，请减少分组。')
    if (++elements > limits.elements) throw new SvgIssue('元素过多，请简化图形。')
    if (!stack.length && (tag !== 'svg' || parts.length)) damaged()
    if (stack.length && (tag === 'svg' || !['svg', 'g'].includes(stack.at(-1)!))) damaged()
    if (tag === 'image' || tag === 'use') reference()
    if (tag === 'style') styleIssue()
    if (!Object.hasOwn(shapes, tag)) unsupported()
    const attrs = get()
    pathLength += (attrs.d?.length ?? 0) + (attrs.points?.length ?? 0)
    if (pathLength > limits.pathLength) throw new SvgIssue('路径过长，请减少锚点。')
    parts.push('<' + tag + attributes(tag, attrs) + '>')
    stack.push(tag)
  })
  parser.on('closeTag', tag => {
    if (stack.pop() !== tag) damaged()
    parts.push('</' + tag + '>')
  })
  parser.parse(source)
  if (stack.length || !parts.length) damaged()
  const svg = parts.join('')
  if (svg.length > limits.bytes) throw new SvgIssue('库内 SVG 大小超限，请精简图形。')
  return svg
}
