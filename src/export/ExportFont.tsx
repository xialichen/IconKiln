import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Package, Type } from 'lucide-react'
import type { Icon } from '../projects/project'
import type { FontRequest } from './fontFiles'
import { downloadSvg, downloadZip } from './download'
import { classConflicts, fontClass } from './fontClass'

type Phase = 'idle' | 'preparing' | 'ready' | 'packing' | 'error'
type FontResult = 'ready' | 'failed' | { zip: Uint8Array<ArrayBuffer>; failed: string[] }
const formats = ['TTF', 'OTF', 'WOFF', 'WOFF2']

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

export function ExportFont({ icons, perIconClass, svgConflict, onClassChange }: Omit<FontRequest, 'format'> & {
  svgConflict: boolean
  onClassChange?: (enabled: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [warning, setWarning] = useState('')
  const [missing, setMissing] = useState<string[]>([])
  const worker = useRef<Worker | null>(null)
  const timer = useRef<number>(0)
  const conflicts = useMemo(() => open && perIconClass ? classConflicts(icons) : [], [icons, open, perIconClass])
  const blocked = !icons.length || conflicts.length > 0

  function stop() {
    clearTimeout(timer.current)
    worker.current?.terminate()
    worker.current = null
  }

  useEffect(() => stop, [])

  function run(task: 'prepare' | FontRequest['format']) {
    if (task === 'prepare') stop()
    setWarning('')
    setPhase(task === 'prepare' ? 'preparing' : 'packing')
    async function fail() {
      stop()
      if (task === 'prepare') setWarning('字体工具准备失败，请检查网络后重试。仍可下载 SVG。')
      else if (task === 'font') setWarning('全部字体生成失败，请检查图形或调整导出范围后重试。仍可下载 SVG。')
      else {
        // 使用点击下载时的范围和文件名，即使等待字体期间已编辑项目。
        try {
          await downloadSvg(icons, 'both')
          setWarning('全部字体生成失败，已打包 SVG 和随包 JSON。请检查图形或调整导出范围后重试。')
        } catch {
          setWarning('全部字体生成失败，SVG 也未能打包。请调整导出范围后重试。')
        }
      }
      setPhase('error')
    }
    try {
      const instance = worker.current ??= new Worker(new URL('./font.worker.ts', import.meta.url), { type: 'module' })
      timer.current = window.setTimeout(fail, 90_000)
      instance.onmessage = (event: MessageEvent<FontResult>) => {
        clearTimeout(timer.current)
        if (event.data === 'failed') return fail()
        setMissing(event.data === 'ready' ? [] : event.data.failed)
        if (event.data !== 'ready') {
          downloadZip(event.data.zip)
          if (event.data.failed.length) {
            const files = task === 'both' ? 'SVG、其余字体和随包 JSON' : '其余字体和随包 JSON'
            setWarning(`${event.data.failed.join('、')} 生成失败，已打包${files}。`)
          }
        }
        setPhase('ready')
      }
      instance.onerror = instance.onmessageerror = fail
      if (task !== 'prepare') instance.postMessage({ icons, perIconClass, format: task } satisfies FontRequest)
    } catch {
      fail()
    }
  }

  return (
    <>
      <button className="lib-action export-toggle" title="下载字体或 SVG 与字体组合包"
        aria-expanded={open} disabled={!icons.length && !open}
        onClick={() => {
          setOpen(!open)
          if (phase === 'idle') run('prepare')
        }}>
        <Type size={17} aria-hidden />图标字体<ChevronDown size={15} aria-hidden />
      </button>
      {open && (
        <div className="font-tools" aria-live="polite">
          <FontWarnings icons={icons} />
          <div className="font-settings">
            <label>
              <input type="checkbox" checked={perIconClass} disabled={!onClassChange}
                onChange={event => onClassChange?.(event.target.checked)} />
              为每枚图标生成 CSS 类
            </label>
            {icons.length > 0 && (perIconClass
              ? <code>.{fontClass(icons[0].name)}</code>
              : <span>默认使用通用类 .icon 和字符</span>)}
          </div>
          {conflicts.length > 0 && (
            <p role="alert" className="export-warning">
              CSS 类名冲突，请改名、调整导出范围或关闭逐图标类。{conflicts.join('。')}
            </p>
          )}
          {phase === 'preparing' && <span>正在准备字体工具，可继续管理图标或下载 SVG。</span>}
          {warning && (
            <div className="font-retry">
              <span role="alert">{warning}</span>
              <button className="lib-action" onClick={() => run('prepare')}>重试准备</button>
            </div>
          )}
          {phase === 'packing' && <span>正在生成字体并打包…</span>}
          {phase === 'ready' && <>
            <span>{icons.length} 枚图标 · {formats.filter(ext => !missing.includes(ext)).join('、')}、样式和本机示例页</span>
            <div className="export-actions">
              <button className="lib-action" onClick={() => run('font')} disabled={blocked}>下载字体 ZIP</button>
              <button className="lib-action" onClick={() => run('both')} disabled={blocked || svgConflict}>
                <Package size={16} aria-hidden />下载组合包（SVG + 字体）
              </button>
            </div>
          </>}
        </div>
      )}
    </>
  )
}
