import { generate, lexer, parse, type CssNode } from 'css-tree'
import { validPath } from './path'
import { limits } from './limits'

export class SvgIssue extends Error {}

export function damaged(): never {
  throw new SvgIssue('SVG 结构损坏，请检查标签、属性和尺寸。')
}

export function unsupported(): never {
  throw new SvgIssue('含有暂不支持的元素或属性，请导出为独立的基础图形。')
}

export function reference(): never {
  throw new SvgIssue('无法使用图形引用，请把依赖转成独立图形。')
}

export function styleIssue(): never {
  throw new SvgIssue('无法使用这份样式，请用填充或描边属性直接指定颜色。')
}

export const shapes: Record<string, string[]> = {
  svg: ['width', 'height', 'viewBox'],
  text: ['x', 'y', 'dx', 'dy'], tspan: ['x', 'y', 'dx', 'dy'],
  use: ['x', 'y', 'width', 'height'],
  linearGradient: ['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform'],
  radialGradient: ['cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientUnits', 'gradientTransform'],
  stop: ['offset'], clipPath: ['clipPathUnits'],
  mask: ['x', 'y', 'width', 'height', 'maskUnits', 'maskContentUnits'],
  g: [], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'], polygon: ['points'], polyline: ['points'], path: ['d'],
}
const paint = new Set([
  'color', 'fill', 'fill-rule', 'fill-opacity', 'opacity', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-linejoin', 'stroke-linecap', 'stroke-miterlimit',
  'stop-color', 'stop-opacity', 'clip-path', 'clip-rule', 'mask',
  'font-size', 'font-family', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing',
])

function fragment(value: string) {
  if (!/^#[\p{L}\p{N}_.:-]{1,160}$/u.test(value)) reference()
  return value
}

function presentation(property: string, value: string) {
  if (value.length > 256) styleIssue()
  if (/url\s*\(/i.test(value)) {
    if (!['fill', 'stroke', 'clip-path', 'mask'].includes(property)) reference()
    const parsed = parse(value, { context: 'value', onParseError: reference })
    if (parsed.type !== 'Value' || parsed.children.size !== 1 || parsed.children.first?.type !== 'Url') reference()
    return 'url(' + fragment(parsed.children.first.value) + ')'
  }
  if (!paint.has(property)) styleIssue()
  if (property === 'font-family') {
    if (!/^[\p{L}\p{N}, '"_-]+$/u.test(value)) styleIssue()
  } else if (!/^[#\w.,%+\-()\s]+$/.test(value)) styleIssue()
  if (value.includes('(') && !/^(?:rgb|hsl)a?\([\d.,%+\-\s]+\)$/i.test(value)) styleIssue()
  if (['font-size', 'letter-spacing'].includes(property) && /^[+-]?[\d.]+$/.test(value)) value += 'px'
  const grammar = property.replace(/^stop-/, '')
  if (lexer.matchProperty(grammar, value).error) styleIssue()
  return value
}

function applyStyle(nodes: Iterable<CssNode>, output: Map<string, string>, sprite = false) {
  for (const node of nodes) {
    if (node.type !== 'Declaration' || node.important || node.value.type === 'Raw') styleIssue()
    const key = node.property.toLowerCase()
    if (sprite && ['display', 'position', 'width', 'height', 'overflow', 'top', 'left', 'visibility'].includes(key)) continue
    output.set(key, presentation(key, generate(node.value)))
  }
}

export interface Rule {
  classes: string[]
  values: Map<string, string>
}

// 只展开同等优先级的单类选择器，按来源顺序应用。原始样式表和类名均不输出。
export function styleRules(text: string): Rule[] {
  if (text.length > 32 * 1024) styleIssue()
  const sheet = parse(text, { onParseError: styleIssue })
  if (sheet.type !== 'StyleSheet') styleIssue()
  const rules: Rule[] = []
  for (const rule of sheet.children) {
    if (rule.type !== 'Rule' || rule.prelude.type !== 'SelectorList') styleIssue()
    const classes: string[] = []
    for (const selector of rule.prelude.children) {
      if (selector.type !== 'Selector' || selector.children.size !== 1 || selector.children.first?.type !== 'ClassSelector') styleIssue()
      classes.push(selector.children.first.name)
    }
    const values = new Map<string, string>()
    applyStyle(rule.block.children, values)
    rules.push({ classes, values })
  }
  return rules
}

function numbers(value: string) {
  const values = value.split(/\s*,\s*|\s+/)
  if (values.some(number => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(number) || !Number.isFinite(+number))) damaged()
  const result = values.map(Number)
  if (result.some(number => Math.abs(number) > limits.coordinate)) damaged()
  return result
}

function transform(value: string) {
  if (value.length > 512) damaged()
  const operations = /([a-zA-Z]+)\(([^()]*)\)/y
  const arity: Record<string, number[]> = {
    matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1],
  }
  const result: string[] = []
  while (value) {
    operations.lastIndex = 0
    const match = operations.exec(value)
    if (!match) damaged()
    const values = numbers(match[2].trim())
    if (!Object.hasOwn(arity, match[1]) || !arity[match[1]].includes(values.length)) damaged()
    result.push(match[1] + '(' + values.join(' ') + ')')
    value = value.slice(match[0].length).replace(/^\s*,?\s*/, '')
  }
  if (!result.length) damaged()
  return result.join(' ')
}

function geometry(key: string, value: string) {
  if (key === 'transform' || key === 'gradientTransform') return transform(value)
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
  if (key.endsWith('Units')) {
    if (value !== 'objectBoundingBox' && value !== 'userSpaceOnUse') damaged()
    return value
  }
  const lengths = numbers(value.replace(/(?:px|%)$/, ''))
  if (lengths.length !== 1 || (/^(width|height|r|rx|ry)$/.test(key) && lengths[0] < 0)) damaged()
  return String(lengths[0]) + (value.endsWith('%') ? '%' : '')
}

export function attributes(tag: string, attrs: Record<string, string>, rules: Rule[], sprite = false) {
  const output = new Map<string, string>()
  for (const [key, raw] of Object.entries(attrs)) {
    const value = raw.trim()
    if (['id', 'style', 'class', 'aria-hidden', 'aria-label', 'aria-labelledby', 'focusable', 'role', 'version'].includes(key)) continue
    if (sprite && ['width', 'height', 'display', 'visibility', 'overflow'].includes(key)) continue
    if (key === 'xmlns' && tag === 'svg' && value === 'http://www.w3.org/2000/svg') continue
    if (key === 'xmlns:xlink' && value === 'http://www.w3.org/1999/xlink') continue
    if (key === 'href' || key === 'xlink:href') {
      if (!['use', 'linearGradient', 'radialGradient'].includes(tag) || output.has('href')) reference()
      output.set('href', fragment(value))
    } else if (paint.has(key)) output.set(key, presentation(key, value))
    else if (key === 'transform' || shapes[tag].includes(key)) output.set(key, geometry(key, value))
    else unsupported()
  }
  if (attrs.class) {
    const classes = new Set(attrs.class.split(/\s+/))
    for (const rule of rules) {
      if (rule.classes.some(name => classes.has(name))) {
        for (const [key, value] of rule.values) output.set(key, value)
      }
    }
  }
  if (attrs.style) {
    if (attrs.style.length > 4096) styleIssue()
    const styles = parse(attrs.style, { context: 'declarationList', onParseError: styleIssue })
    if (styles.type !== 'DeclarationList') styleIssue()
    applyStyle(styles.children, output, sprite)
  }
  if (tag === 'svg' && !sprite) {
    if (['width', 'height'].some(key => Number(output.get(key)) > limits.side)) {
      throw new SvgIssue('画布尺寸超限，请将宽和高缩小至 4096 像素以内。')
    }
    if (!output.has('viewBox')) {
      const width = output.get('width') ?? '300'
      const height = output.get('height') ?? '150'
      output.set('viewBox', geometry('viewBox', '0 0 ' + width + ' ' + height))
    }
    output.set('xmlns', 'http://www.w3.org/2000/svg')
  }
  if (tag === 'use' && !output.has('href')) reference()
  return output
}
