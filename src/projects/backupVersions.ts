import type { BackupFile } from './backup'

// 按目标版本从 v3 开始排列。每一步只接收上一版，按目标格式解码成可核对的项目快照。
interface BackupMigration {
  upgrade(previous: unknown): unknown
  decode(file: unknown): BackupFile
}

// 从 v2 快照继续迁移。版本与数据库结构及本机保存版本无关。
export const migrations: readonly BackupMigration[] = []
