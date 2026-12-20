import type { BackupFile } from '../../src/projects/backup'

// 仅在测试站模拟两次字段改名。正常构建不含后续版本或这些故障样本。
type V2 = Omit<BackupFile, 'project'> & { metadata: BackupFile['project'] }
type V3 = Omit<V2, 'icons'> & { drawings: BackupFile['icons'] }

export const migrations = [
  {
    upgrade({ project, ...rest }: BackupFile): V2 {
      if (project.name === '中间版本损坏') project.codepoints = {}
      return { ...rest, version: 2, metadata: project }
    },
    decode({ metadata, ...rest }: V2): BackupFile {
      return { ...rest, version: 1, project: metadata }
    },
  },
  {
    upgrade({ icons, ...rest }: V2): V3 {
      if (rest.metadata.name === '末版改动标记') icons[0].marked = !icons[0].marked
      if (rest.metadata.name === '末版改动历史') rest.history.nodes[0].redo = null
      return { ...rest, version: 3, drawings: icons }
    },
    decode({ metadata, drawings, ...rest }: V3): BackupFile {
      return { ...rest, version: 1, project: metadata, icons: drawings }
    },
  },
]
