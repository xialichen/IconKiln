import type { Connection } from './chat'

// 授权独立于项目内容、历史和备份。只按本机项目身份识别，恢复副本有自己的身份。
function prefix(projectId: string) {
  return 'iconkiln.library.' + projectId + '.'
}

export function grantKey(projectId: string, connection: Connection) {
  return prefix(projectId) + JSON.stringify([connection.endpoint, connection.model])
}

export function readGrant(scope: string) {
  try {
    return localStorage.getItem(scope)
  } catch {
    return null
  }
}

export function clearProjectGrants(projectId: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix(projectId))) localStorage.removeItem(key)
    }
  } catch {
    // 无法使用本机存储时，查库始终关闭。
  }
}
