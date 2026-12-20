import { checkSvg, drawSvg } from '../svg/check'
import { chatCompletion, containsKey, type Connection } from './chat'

export interface Candidate {
  name: string
  svg: string
}

function submissions(payload: unknown): unknown[] {
  if (payload && typeof payload === 'object' && 'candidates' in payload && Array.isArray(payload.candidates)) {
    return payload.candidates
  }
  return []
}

function finalCandidates(content: string): unknown[] {
  try {
    return submissions(JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')))
  } catch {
    // 不从说明、草稿或一段不完整的回复中猜测模型要交付的图形。
  }
  return []
}

export interface GenerationInput {
  prompt: string
  source?: Candidate
}

interface Task extends GenerationInput {
  connection: Connection
  key: string
  useTools: boolean
  signal: AbortSignal
  deliver: (candidate: Candidate) => void
  report: (message: string) => void
}

const tools = [{
  type: 'function',
  function: {
    name: 'render_svg',
    description: '查看你在本次任务中绘制的 SVG。按指定边长返回 PNG 预览，仅供你试画，不会交给用户。',
    parameters: {
      type: 'object', required: ['svg', 'size'], additionalProperties: false,
      properties: { svg: { type: 'string' }, size: { type: 'integer', minimum: 1, maximum: 1024 } },
    },
  },
}, {
  type: 'function',
  function: {
    name: 'deliver_candidates',
    description: '可选。把完成的候选立即交给用户。可分批交付，不能撤回或改写。交过的候选无需在最终回复中重复。',
    parameters: {
      type: 'object', required: ['candidates'], additionalProperties: false,
      properties: {
        candidates: {
          type: 'array', items: {
            type: 'object', required: ['name', 'svg'], additionalProperties: false,
            properties: { name: { type: 'string' }, svg: { type: 'string' } },
          },
        },
      },
    },
  },
}]

type Result = { text: string; preview?: string }

async function render(args: unknown, signal: AbortSignal): Promise<Result> {
  if (!args || typeof args !== 'object' || !('svg' in args) || typeof args.svg !== 'string' ||
      !('size' in args) || typeof args.size !== 'number' || !Number.isInteger(args.size) ||
      args.size < 1 || args.size > 1024) return { text: '请提供 SVG 和 1 至 1024 之间的整数尺寸。' }
  const checked = await checkSvg(args.svg, signal)
  signal.throwIfAborted()
  if ('error' in checked) return { text: checked.error }
  try {
    const ctx = await drawSvg(checked.svg, args.size)
    return { text: '试画预览见后续图片。', preview: ctx.canvas.toDataURL('image/png') }
  } catch {
    return { text: '无法渲染预览，请检查图形。' }
  }
}

const instructions = '根据用户要求创作多个独立的 SVG 图标。使用完整的 SVG 源码，不引入外部资源或脚本。可直接交稿，工具均为可选。最终交稿只回复 JSON {"candidates":[{"name":"图标名","svg":"完整 SVG 源码"}]}。'

async function deliverItems(items: unknown[], { key, signal, deliver, report }: Task) {
  let accepted = 0
  if (items.length > 64) {
    report('单次交稿超过 64 枚，已跳过超出部分。')
    items = items.slice(0, 64)
  }
  for (const [index, item] of items.entries()) {
    if (!item || typeof item !== 'object' || !('svg' in item) || typeof item.svg !== 'string') {
      report('第 ' + (index + 1) + ' 枚缺少 SVG 源码。')
      continue
    }
    const name = ('name' in item && typeof item.name === 'string' && item.name.trim()) || 'icon'
    if (containsKey(name, key) || containsKey(item.svg, key)) {
      report('回复包含凭据，已跳过。')
      continue
    }
    const checked = await checkSvg(item.svg, signal)
    signal.throwIfAborted()
    if ('error' in checked) report(name + ' · ' + checked.error)
    else {
      deliver({ name, svg: checked.svg })
      accepted++
    }
  }
  return accepted
}

export async function generate(task: Task) {
  const { connection, key, prompt, source, signal, report } = task
  const content = source ? `请修改图标「${source.name}」\n${source.svg}\n修改要求\n${prompt}` : prompt
  if (containsKey(content, key)) return report('请移除需求或指定图形中的密钥，未发送请求。')
  const messages: unknown[] = [{ role: 'system', content: instructions }, { role: 'user', content }]
  let lastCall: string | undefined
  let calls = 0
  let delivered = 0
  let remaining = 8 * 1024 * 1024
  for (;;) {
    signal.throwIfAborted()
    remaining -= new TextEncoder().encode(JSON.stringify(messages)).length
    if (remaining < 0) return report('本次任务的消息总量已达上限，请精简需求后重试。')
    let reply
    try {
      reply = await chatCompletion(connection, key, messages, signal, 1024 * 1024, task.useTools ? tools : undefined)
    } catch {
      if (signal.reason === 'timeout') return report('等待回复超时，结果未知，未自动重试。请核对服务端记录后再生成。')
      if (signal.aborted) return report('已停止生成，结果未知。已发出的请求无法收回，服务仍可能计费。')
      return report('无法确认请求是否送达，结果未知，未自动重试。请检查网络、跨域设置、本机权限和重定向。')
    }
    signal.throwIfAborted()
    if ('error' in reply) return report(reply.error)
    const { message } = reply
    const items = finalCandidates(message.content)
    if (items.length) delivered += await deliverItems(items, task)
    if (!message.tool_calls) {
      if (!items.length && !delivered) report('模型未交付可识别的候选，请调整需求后重试。')
      return
    }
    messages.push(message)
    const images: unknown[] = []
    for (const call of message.tool_calls) {
      if (++calls > 24) return report('本次任务工具调用已达上限。')
      let args: unknown
      try {
        args = JSON.parse(call.function.arguments)
      } catch {
        return report('模型工具参数无效，请重试。')
      }
      // 只拦下毫无进展的连续重复。调整图形、尺寸或交付新方案后仍可继续试画。
      const signature = JSON.stringify([call.function.name, args, delivered])
      if (signature === lastCall) return report('模型重复请求相同内容，已停止后续调用。')
      lastCall = signature
      let result: Result
      if (call.function.name === 'render_svg') {
        result = await render(args, signal)
      } else if (call.function.name === 'deliver_candidates') {
        const count = await deliverItems(submissions(args), task)
        delivered += count
        result = { text: '本批已交付 ' + count + ' 枚。' }
      } else {
        result = { text: '本次任务不提供该工具。' }
      }
      signal.throwIfAborted()
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.text })
      if (result.preview) images.push(
        { type: 'text', text: '试画预览 ' + call.id },
        { type: 'image_url', image_url: { url: result.preview } },
      )
    }
    // Chat Completions 的 tool 消息只放文本。待本批所有工具应答后再附图片。
    if (images.length) messages.push({ role: 'user', content: images })
  }
}
