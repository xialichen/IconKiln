import { useState } from 'react'
import { Download } from 'lucide-react'
import { downloadBackup } from './backup'
import type { Project } from './project'

export function BackupButton({ project }: { project: Project }) {
  const [status, setStatus] = useState<string>()
  function download() {
    try {
      downloadBackup(project)
      setStatus('已发起下载，请核对文件')
    } catch {
      setStatus('下载失败，请重试')
    }
  }
  return (
    <>
      <button type="button" className="icon-button" onClick={download}>
        <Download size={16} aria-hidden />下载项目备份
      </button>
      {status && <small role="status">{status}</small>}
    </>
  )
}
