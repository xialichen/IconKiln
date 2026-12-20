import { readFile, readdir, writeFile } from 'node:fs/promises'
import { runtimeNotices } from './font-assets.mjs'

// 包括独立打包的 Worker，使用锁文件里的生产依赖及其随附许可。
const { packages } = JSON.parse(await readFile('package-lock.json', 'utf8'))
const notices = ['\uFEFF图铸 · 第三方软件许可\n可从下列链接下载各版本的 npm 源码包。']
for (const [path, entry] of Object.entries(packages)) {
  if (!path || entry.dev) continue
  const { name, version } = JSON.parse(await readFile(`${path}/package.json`, 'utf8'))
  const license = (await readdir(path)).find(file => /^licen[cs]e(\.(md|txt))?$/i.test(file))
  if ((!license && name !== 'pyodide') || !entry.integrity || entry.version !== version) {
    throw new Error(`请核对 ${name} 的版本、锁文件和许可`)
  }
  const url = `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`
  const text = name === 'pyodide' ? '图铸原样提供以下字体运行资源。\n' + await runtimeNotices()
    : await readFile(`${path}/${license}`, 'utf8')
  notices.push(`${name} ${version} · ${entry.license}\n${url}\n\n${text.trim()}`)
}
await writeFile('public/THIRD-PARTY.txt', notices.join('\n\n----------------------------------------\n\n') + '\n')
