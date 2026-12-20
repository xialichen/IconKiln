import { graphicVersion, type Icon } from '../projects/project'
import { drawSvg } from '../svg/check'
import { containsKey } from './chat'

const pageSize = 12
const paging = {
  offset: { type: 'integer', minimum: 0, description: '从第几个匹配项开始，默认为 0。' },
  limit: { type: 'integer', minimum: 1, maximum: pageSize },
}

const searchFields = { query: { type: 'string' }, ...paging }
const previewSize = { type: 'integer', minimum: 1, maximum: 1024 }

function iconFields(images: boolean) {
  return {
    id: { type: 'string' },
    format: { type: 'string', enum: images ? ['svg', 'preview', 'both'] : ['svg'] },
    ...(images ? { size: previewSize } : {}),
  }
}

export interface ToolResult {
  text: string
  images?: { label: string; url: string }[]
  summary?: string
  references?: string[]
}

export function libraryTools(images: boolean) {
  return [{
    type: 'function',
    function: {
      name: 'search_icons',
      description: '按名称关键词分页查找当前项目图标。只返回名称和本次任务可用的标识。可省略关键词查看全部名称。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: searchFields,
      },
    },
  }, ...(images ? [{
    type: 'function',
    function: {
      name: 'browse_icons',
      description: '分页浏览当前项目的名称、任务标识和 48 px 缩略图。图片与标识对应。',
      parameters: { type: 'object', additionalProperties: false, properties: paging },
    },
  }] : []), {
    type: 'function',
    function: {
      name: 'get_icon',
      description: '按本次任务的标识查看参考图，不改变修改目标。' +
        (images ? '可取预览图、库内 SVG 或两者，预览图默认 72 px。' : '可取库内 SVG。'),
      parameters: {
        type: 'object', required: ['id', 'format'], additionalProperties: false,
        properties: iconFields(images),
      },
    },
  }]
}

function validFields(value: unknown, properties: object): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => Object.hasOwn(properties, key))
}

// 只在当前任务中保留查到的标识，不把项目、码位和持久身份交给模型。
export function referenceLookup(icons: Icon[], key: string, imagesAllowed: boolean, verify: () => void) {
  const references = new Map<string, Icon>()

  async function preview(icon: Icon, id: string, size: number) {
    verify()
    const ctx = await drawSvg(icon.svg, size)
    verify()
    return { label: '参考图 ' + id + ' · ' + icon.name, url: ctx.canvas.toDataURL('image/png') }
  }

  async function lookup(name: string, args: unknown): Promise<ToolResult> {
    const browse = imagesAllowed && name === 'browse_icons'
    if (name === 'search_icons' || browse) {
      const fields = browse ? paging : searchFields
      if (!validFields(args, fields)) return { text: '查找参数无效。' }
      const { query = '', offset = 0, limit = pageSize } = args
      if (typeof query !== 'string' || typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 ||
          typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > pageSize) {
        return { text: '请提供名称关键词和有效分页范围。' }
      }
      const keyword = query.toLowerCase()
      const matches = icons.filter(icon => icon.name.toLowerCase().includes(keyword))
      const page = matches.slice(offset, offset + limit)
      if (page.some(icon => containsKey(icon.name, key) || (browse && containsKey(icon.svg, key)))) {
        return { text: '这页内容不可用。' }
      }
      const items = page.map(icon => {
        const id = crypto.randomUUID()
        references.set(id, icon)
        return { id, name: icon.name }
      })
      const nextOffset = offset + limit < matches.length ? offset + limit : null
      const images = []
      if (browse) {
        for (const [i, icon] of page.entries()) images.push(await preview(icon, items[i].id, 48))
      }
      const names = items.map(item => item.name).join('、') || '无匹配'
      return {
        text: JSON.stringify({ icons: items, nextOffset }), images,
        references: browse ? items.map(item => item.name) : [],
        summary: (browse ? '名称和缩略图 · ' : '查找名称 · ') + names,
      }
    }
    if (name === 'get_icon') {
      const fields = iconFields(imagesAllowed)
      if (!validFields(args, fields) || typeof args.id !== 'string') {
        return { text: '请提供本次任务的标识和可用的格式。' }
      }
      const { id, format, size = 72 } = args
      const image = format === 'preview' || format === 'both'
      const source = format === 'svg' || format === 'both'
      if (typeof format !== 'string' || !fields.format.enum.includes(format) || typeof size !== 'number' ||
          !Number.isInteger(size) || size < previewSize.minimum || size > previewSize.maximum) {
        return { text: '不支持此格式或尺寸。' }
      }
      const icon = references.get(id)
      if (!icon || containsKey(icon.svg, key)) return { text: '标识无效或图标不可用。' }
      return {
        text: JSON.stringify({ id, name: icon.name, svg: source ? icon.svg : undefined }),
        images: image ? [await preview(icon, id, size)] : [],
        references: [icon.name],
        summary: [image && '参考图预览', source && 'SVG 源码', icon.name].filter(Boolean).join(' · '),
      }
    }
    return { text: '本次任务不提供该工具。' }
  }

  // 工具历史会随下一次请求重发，已经提及过的对象也必须仍是同一枚、同一版。
  function update(next: Icon[]) {
    icons = next
    const current = new Map(next.map(icon => [icon.id, icon]))
    for (const ref of references.values()) {
      const item = current.get(ref.id)
      if (!item || item.name !== ref.name || graphicVersion(item) !== graphicVersion(ref)) return false
    }
    return true
  }

  return { lookup, update }
}
