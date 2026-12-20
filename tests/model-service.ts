import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'

export async function listenForModelRequests(server: Server) {
  // Windows 自动分配的端口可能被 Edge 拦截（例如 6667）。只在动态端口区间启动本机服务。
  for (let attempt = 0; ; attempt++) {
    const port = randomInt(49152, 65536)
    server.listen(port, '127.0.0.1')
    try {
      await once(server, 'listening')
      return `http://127.0.0.1:${port}/v1`
    } catch (error) {
      if (attempt >= 5 || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    }
  }
}
