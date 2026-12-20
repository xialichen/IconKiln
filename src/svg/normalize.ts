import { decode, Parser } from 'saxen'
import type { CheckedSvg } from './check'
import { attributes, damaged, reference, shapes, styleRules, SvgIssue, unsupported, type Rule } from './attributes'
import { limits } from './limits'

const gradients = ['linearGradient', 'radialGradient']
const definitions = new Set(['defs', 'symbol', 'style', 'title', 'desc', 'clipPath', 'mask', ...gradients])

interface Element {
  tag: string
  attrs: Record<string, string>
  children: (Element | string)[]
}

function xml(value: string) {
  if (/&(?!amp;|lt;|gt;|apos;|quot;|#\d+;|#x[\da-fA-F]+;)/.test(value)) damaged()
  return decode(value)
}

function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function read(source: string) {
  const parser = new Parser()
  let root: Element | undefined
  const symbols: Element[] = []
  const stack: Element[] = []
  const ids = new Map<string, Element>()
  const rules: Rule[] = []
  let elements = 0
  let pathLength = 0
  parser.on('error', damaged).on('warn', damaged)
  parser.on('attention', unsupported).on('cdata', unsupported)
  parser.on('question', value => {
    if (!/^<\?xml\s/.test(value) || root) unsupported()
  })
  parser.on('text', value => {
    const parent = stack.at(-1)
    if (parent && ['text', 'tspan', 'style', 'title', 'desc'].includes(parent.tag)) parent.children.push(xml(value))
    else if (value.trim()) damaged()
  })
  parser.on('openTag', (tag, get) => {
    if (stack.length >= limits.depth) throw new SvgIssue('嵌套过深，请减少分组。')
    if (++elements > limits.elements) throw new SvgIssue('元素过多，请简化图形。')
    const parent = stack.at(-1)
    if (!parent && (tag !== 'svg' || root)) damaged()
    if (parent) {
      if (gradients.includes(parent.tag)) {
        if (tag !== 'stop') damaged()
      } else if (parent.tag === 'text' || parent.tag === 'tspan') {
        if (tag !== 'tspan') damaged()
      } else if (tag === 'stop' || tag === 'tspan' || !['svg', 'g', 'defs', 'symbol', 'clipPath', 'mask'].includes(parent.tag)) damaged()
    }
    if (tag !== 'image' && !Object.hasOwn(shapes, tag) && !definitions.has(tag)) unsupported()
    const attrs = get()
    for (const key of Object.keys(attrs)) attrs[key] = xml(attrs[key])
    const node: Element = { tag, attrs, children: [] }
    if (attrs.id) {
      if (ids.has(attrs.id)) throw new SvgIssue('图形标识重复，无法拆分。请为每个图形使用唯一 id。')
      ids.set(attrs.id, node)
    }
    if (tag === 'symbol') {
      if (!attrs.id?.trim() || stack.some(item => item.tag !== 'svg' && item.tag !== 'defs')) {
        throw new SvgIssue('无法拆分图标，请给每个 symbol 命名并移至顶层或 defs 中。')
      }
      symbols.push(node)
    }
    pathLength += (attrs.d?.length ?? 0) + (attrs.points?.length ?? 0)
    if (pathLength > limits.pathLength) throw new SvgIssue('路径过长，请减少锚点。')
    if (parent) parent.children.push(node)
    else root = node
    stack.push(node)
  })
  parser.on('closeTag', tag => {
    const node = stack.pop()
    if (node?.tag !== tag) damaged()
    if (tag === 'style') rules.push(...styleRules(node.children.join('')))
  })
  parser.parse(source)
  if (stack.length || !root) damaged()
  return { root, symbols, ids, rules }
}

function visible({ tag, children }: Element): boolean {
  if (definitions.has(tag)) return false
  if (tag === 'svg' || tag === 'g') return children.some(child => typeof child !== 'string' && visible(child))
  return true
}

function linkTarget(key: string, tag: string, value: string, ids: Map<string, Element>) {
  const id = key === 'href' ? value.slice(1) : value.startsWith('url(#') ? value.slice(5, -1) : undefined
  if (id === undefined) return
  const target = ids.get(id)
  if (!target || target.tag === 'image') reference()
  if (key === 'href' && tag === 'use') {
    if (target.tag !== 'symbol' && (definitions.has(target.tag) || target.tag === 'stop')) reference()
  } else if (key === 'mask' ? target.tag !== 'mask' : key === 'clip-path' ? target.tag !== 'clipPath' :
    !gradients.includes(target.tag)) reference()
  return target
}

// 用图形和依赖的内容生成前缀。原文件的 id 不进入结果，库内 SVG 再检查时前缀不变。
async function prefixFor(source: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return 'ik-' + Array.from(new Uint8Array(hash, 0, 16), byte => byte.toString(16).padStart(2, '0')).join('') + '-'
}

async function serialize(root: Element, ids: Map<string, Element>, rules: Rule[]) {
  const visited = new Set<Element>()
  const children = new Set<Element>()
  const references = new Map<Element, number>()
  const checked = new Map<Element, Map<string, string | Element>>()
  let warning: string | undefined
  let elements = 0
  let pathLength = 0

  function visit(node: Element) {
    if (visited.has(node)) reference()
    // 复用节点只需解析一次，但每处引用都要绘制，同样计入展开后的开销。
    pathLength += (node.attrs.d?.length ?? 0) + (node.attrs.points?.length ?? 0)
    if (++elements > limits.elements || visited.size >= limits.depth || pathLength > limits.pathLength) {
      throw new SvgIssue('图形引用展开超限，请减少复用次数或简化路径。')
    }
    visited.add(node)
    let attrs = checked.get(node)
    if (!attrs) {
      attrs = new Map<string, string | Element>()
      for (const [key, value] of attributes(node.tag === 'symbol' ? 'svg' : node.tag, node.attrs, rules)) {
        const target = linkTarget(key, node.tag, value, ids)
        attrs.set(key, target ?? value)
        if (target && !references.has(target)) references.set(target, references.size)
      }
      checked.set(node, attrs)
    }
    for (const value of attrs.values()) if (typeof value !== 'string') visit(value)
    for (const child of node.children) {
      if (typeof child === 'string' || definitions.has(child.tag)) continue
      if (child.tag === 'image') {
        warning = '已移除外部图片或嵌入图片，徽标等内容可能缺失。请核对预览。'
        continue
      }
      children.add(child)
      visit(child)
    }
    visited.delete(node)
  }

  visit(root)
  // 已随可见内容或其他依赖输出的节点不能重复放进 defs。
  const dependencies = [...references.keys()].filter(node => !children.has(node))
  function encode(prefix: string) {
    function emit(node: Element): string {
      const tag = node.tag === 'symbol' ? 'svg' : node.tag
      let svg = '<' + tag
      if (references.has(node)) svg += ' id="' + prefix + references.get(node) + '"'
      for (const [key, value] of checked.get(node)!) {
        const id = typeof value === 'string' ? value : '#' + prefix + references.get(value)
        const content = typeof value === 'string' || key === 'href' ? id : 'url(' + id + ')'
        svg += ' ' + key + '="' + escapeXml(content) + '"'
      }
      svg += '>'
      if (node === root && dependencies.length) svg += '<defs>' + dependencies.map(emit).join('') + '</defs>'
      for (const child of node.children) {
        if (typeof child === 'string') svg += escapeXml(child)
        else if (children.has(child)) svg += emit(child)
      }
      return svg + '</' + tag + '>'
    }
    return emit(root)
  }
  const svg = encode('')
  return { svg: references.size ? encode(await prefixFor(svg)) : svg, warning }
}

export async function normalize(source: string): Promise<CheckedSvg[]> {
  const { root, symbols, ids, rules } = read(source)
  const items = symbols.length && !visible(root) ? symbols : [...symbols, root]
  const results: CheckedSvg[] = []
  // 隐藏或零尺寸的文件容器只提供可继承的样式。每枚图标使用自己的画布。
  const inherited = symbols.length ? Object.fromEntries(attributes('svg', root.attrs, rules, true)) : {}
  let bytes = 0
  for (const item of items) {
    const symbol = item === root ? undefined : item.attrs.id.trim()
    try {
      const { svg, warning } = await serialize(item === root ? root : {
        tag: 'svg', attrs: { ...inherited, ...item.attrs }, children: item.children,
      }, ids, rules)
      bytes += new TextEncoder().encode(svg).length
      if (bytes > limits.bytes) throw new SvgIssue('库内 SVG 大小超限，请精简或分批导入。')
      // 拆分、补齐 defs、改写 id 都可能改变大小和结构。复核独立结果，保证备份能原样恢复。
      if (svg !== source) {
        const output = read(svg)
        const checked = await serialize(output.root, output.ids, output.rules)
        if (checked.warning || checked.svg !== svg) damaged()
      }
      const note = svg.includes('<text') ? '文字外观随本机字体而变。如需固定字形，请先转为轮廓。' : undefined
      results.push({ svg, symbol, note, warning })
    } catch (error) {
      if (error instanceof SvgIssue) results.push({ error: error.message, symbol })
      else throw error
    }
  }
  return results
}
