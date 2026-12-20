import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { BackupIssue } from './backupJson'
import { downloadBackup } from './backup'
import type { Project } from './project'

export function BackupButton({ project }: { project: Project }) {
  const [status, setStatus] = useState<string>()
  const [preparing, setPreparing] = useState(false)
  useEffect(() => { setStatus(undefined) }, [project])
  async function download() {
    setPreparing(true)
    await new Promise(resolve => setTimeout(resolve, 0))
    try {
      downloadBackup(project)
      setStatus('已发起下载，请核对文件')
    } catch (error) {
      setStatus(error instanceof BackupIssue ? '未下载备份。' + error.message + '已保留全部内容。' : '下载失败，请重试')
    } finally {
      setPreparing(false)
    }
  }
  return (
    <>
      <button type="button" className="icon-button" disabled={preparing} onClick={download}>
        <Download size={16} aria-hidden />下载项目备份
      </button>
      <small role="status">{preparing ? '正在准备备份…' : status ?? '此版本在本页尚未发起备份'}</small>
    </>
  )
}
