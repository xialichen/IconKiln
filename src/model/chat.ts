export interface Connection {
  endpoint: string
  model: string
}

// https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety
const openAIKeyPolicy = '请勿在网页中使用 OpenAI 普通 API Key。请选择允许网页直连的兼容服务及其专用凭据。'

export function containsKey(value: string, key: string) {
  if (!key) return false
  if (value.includes(key)) return true
  try {
    return decodeURIComponent(value).includes(key)
  } catch {
    return false
  }
}

type ConnectionIssue = { reason: 'invalid' | 'unsupportedKey'; message: string }
export type SendResult = { status: 'success' | 'error' | 'unknown'; message: string }

function invalid(message: string): ConnectionIssue {
  return { reason: 'invalid', message }
}

export function parseConnection(address: string, model: string, key: string): Connection | ConnectionIssue {
  const url = URL.parse(address)
  if (!url || !/^https?:\/\/[^/]/i.test(address) || /[\s\\]/.test(address)) {
    return invalid('请输入完整的 HTTPS 服务地址。')
  }
  if (url.hostname.replace(/\.+$/, '') === 'api.openai.com') return { reason: 'unsupportedKey', message: openAIKeyPolicy }
  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(\.\d+){3}$/.test(url.hostname)
  if (url.protocol !== 'https:' && !loopback) return invalid('公网服务必须使用 HTTPS。')
  if (url.username || url.password || /[?#]/.test(address)) {
    return invalid('请移除地址中的账号、密钥、查询参数或片段。')
  }
  if (containsKey(address, key) || containsKey(url.href, key) || containsKey(model, key)) {
    return invalid('请将密钥仅填入 API Key，服务地址和模型名中不能包含密钥。')
  }
  if (/[^\x21-\x7e]/.test(key)) return invalid('密钥格式错误，未发送请求。请检查空格或特殊字符。')
  const path = url.pathname.replace(/\/+$/, '') || '/v1'
  url.pathname = path.endsWith('/chat/completions') ? path : path + '/chat/completions'
  return { endpoint: url.href, model }
}

function serviceError(status: number) {
  if (status === 401) return '认证失败，请检查本页密钥是否有效。'
  if (status === 403) return '服务拒绝访问，请确认允许网页调用此模型。'
  if (status === 429) return '请检查调用额度或稍后手动重试。'
  if (status === 404) return '请核对服务地址和模型名。'
  return '请核对接口和模型，或稍后手动重试。'
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

interface AssistantMessage {
  role: 'assistant'
  content: string
  tool_calls?: ToolCall[]
}

type Completion = { error: string } | { message: AssistantMessage }

export async function chatCompletion(
  { endpoint, model }: Connection, key: string, messages: unknown[], signal: AbortSignal, maxBytes: number,
  tools?: unknown[],
): Promise<Completion> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, tools }),
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
  })
  // 服务可能在错误正文中回显认证信息。只用状态码和固定文案提示。
  if (!response.ok) {
    await response.body?.cancel()
    return { error: `HTTP ${response.status} · ${serviceError(response.status)}` }
  }
  // 按实际读到的字节计数，也限制压缩过或未标明长度的响应。
  const reader = response.body?.getReader()
  if (!reader) return { error: '服务没有返回内容，请核对接口。' }
  const decoder = new TextDecoder()
  let bytes = 0
  let content = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > maxBytes) {
      await reader.cancel()
      return { error: '服务回复过大，已停止读取。请检查模型输出限制。' }
    }
    content += decoder.decode(value, { stream: true })
  }
  signal.throwIfAborted()
  const invalid = { error: '响应格式无效，请确认服务支持 Chat Completions。' }
  let message
  try {
    message = JSON.parse(content + decoder.decode())?.choices?.[0]?.message
  } catch {
    return invalid
  }
  if (message?.refusal) return { error: '模型拒绝了请求，请检查模型限制。' }
  if (message?.role !== 'assistant') return invalid
  const text = message.content ?? ''
  if (typeof text !== 'string') return invalid
  // 后续对话只带上协议所需字段，忽略服务附加的数据。
  const answer: AssistantMessage = { role: 'assistant', content: text }
  if (tools && Array.isArray(message.tool_calls) && message.tool_calls.length) {
    answer.tool_calls = []
    for (const call of message.tool_calls) {
      const fn = call?.function
      if (call?.type !== 'function' || typeof call.id !== 'string' || !call.id ||
          typeof fn?.name !== 'string' || typeof fn.arguments !== 'string') return invalid
      answer.tool_calls.push({
        type: 'function', id: call.id, function: { name: fn.name, arguments: fn.arguments },
      })
    }
  } else if (!text.trim()) return invalid
  if (containsKey(JSON.stringify(answer), key)) return { error: '回复含有凭据，已停止处理。' }
  return { message: answer }
}
