import { useEffect, useMemo, useRef, useState } from 'react'
import { Type } from 'lucide-react'
import type { Icon } from '../projects/project'
import { downloadZip } from './download'

type Phase = 'idle' | 'preparing' | 'ready' | 'failed' | 'packing' | 'error'
type FontResult = 'ready' | 'failed' | { zip: Uint8Array<ArrayBuffer>; failed: string[] }

// 图标管理器已将样式和本地引用写入库内 SVG 的属性，下载之前即可按范围提示。
const losses = [
  { match: /<text\b/, message: '字体不绘制文字。纯文字图标保留码位，对应空字形。' },
  { match: / (fill|stroke)="url\(#/, message: '渐变会转为单色。' },
  { match: / (clip-path|mask)="url\(#/, message: '字体忽略裁剪和蒙版，可能露出原本被遮挡的部分。' },
  { match: /<(svg|g|use)\b[^>]* opacity="/, message: '分组透明度会逐层应用，重叠处可能变深。' },
]

function FontWarnings({ icons }: { icons: Pick<Icon, 'name' | 'svg'>[] }) {
  const warnings = useMemo(() => losses.map(({ match, message }) => ({
    message,
    names: icons.filter(icon => match.test(icon.svg)).map(icon => icon.name),
  })).filter(warning => warning.names.length), [icons])
  if (!warnings.length) return null
  return (
    <section className="export-warning export-caution" aria-label="字体转换提示">
      {warnings.map(({ names, message }) => (
        <p key={message}><strong>{names.join('、')}</strong> · {message}</p>
      ))}
      <p>可继续下载字体。需要原效果时，请一并交付 SVG。</p>
    </section>
  )
}

export function ExportFont({ icons }: { icons: Icon[] }) {
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [failed, setFailed] = useState<string[]>([])
  const worker = useRef<Worker | null>(null)
  const timer = useRef<number>(0)

  function stop() {
    clearTimeout(timer.current)
    worker.current?.terminate()
    worker.current = null
  }

  useEffect(() => stop, [])

  function run(task: 'prepare' | 'pack') {
    if (task === 'prepare') stop()
    setFailed([])
    setPhase(task === 'prepare' ? 'preparing' : 'packing')
    function fail() {
      stop()
      setPhase(task === 'prepare' ? 'failed' : 'error')
    }
    try {
      const instance = worker.current ??= new Worker(new URL('./font.worker.ts', import.meta.url), { type: 'module' })
      timer.current = window.setTimeout(fail, 90_000)
      instance.onmessage = (event: MessageEvent<FontResult>) => {
        clearTimeout(timer.current)
        if (event.data === 'failed') return fail()
        if (event.data !== 'ready') {
          downloadZip(event.data.zip)
          setFailed(event.data.failed)
        }
        setPhase('ready')
      }
      instance.onerror = instance.onmessageerror = fail
      if (task === 'pack') instance.postMessage(icons.map(({ name, codepoint, svg }) => ({ name, codepoint, svg })))
    } catch {
      fail()
    }
  }

  return (
    <>
      <button className="lib-action" aria-expanded={open} disabled={!icons.length && !open}
        onClick={() => {
          setOpen(!open)
          if (phase === 'idle') run('prepare')
        }}>
        <Type size={17} aria-hidden />图标字体
      </button>
      {open && (
        <div className="font-tools" aria-live="polite">
          <FontWarnings icons={icons} />
          {phase === 'preparing' && <span>正在准备字体工具，可继续管理图标或下载 SVG。</span>}
          {(phase === 'failed' || phase === 'error') && <>
            <span role="alert">{phase === 'failed' ? '字体工具准备失败，请检查网络后重试。' : '全部字体生成失败，请检查图形或调整导出范围后重试。'}仍可下载 SVG。</span>
            <button className="lib-action" onClick={() => run('prepare')}>重试准备</button>
          </>}
          {phase === 'packing' && <span>正在生成字体并打包…</span>}
          {phase === 'ready' && <>
            {failed.length > 0 && <>
              <span role="alert">{failed.join('、')} 生成失败，已打包其余可用文件。</span>
              <button className="lib-action" onClick={() => run('prepare')}>重试准备</button>
            </>}
            <span>{icons.length} 枚图标 · TTF、OTF、WOFF、WOFF2、样式和本机示例页</span>
            <button className="lib-action" onClick={() => run('pack')} disabled={!icons.length}>下载字体 ZIP</button>
          </>}
        </div>
      )}
    </>
  )
}
