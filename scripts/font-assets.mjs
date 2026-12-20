import { hash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { unzipSync } from 'fflate'

const cache = process.env.ICONKILN_FONT_CACHE || join(tmpdir(), 'iconkiln-font-cache')

function checked(name, data, digest) {
  if (hash('sha256', data) !== digest) throw new Error(`字体工具校验失败，请核对 ${name}`)
  return data
}

// 缓存与 node_modules 分开，离线重装依赖后仍可构建。每次使用前都核对摘要。
async function cached(name, url, digest) {
  const path = join(cache, name)
  try {
    return checked(path, await readFile(path), digest)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(45_000) })
  if (!response.ok) throw new Error(`${url} 返回 ${response.status}`)
  const data = checked(name, Buffer.from(await response.arrayBuffer()), digest)
  await mkdir(cache, { recursive: true })
  await writeFile(path, data)
  return data
}

const binaries = {
  'pyodide/pyodide.mjs': '1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70',
  'pyodide/pyodide.asm.mjs': '22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972',
  'pyodide/pyodide.asm.wasm': 'e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329',
  'pyodide/pyodide-lock.json': '5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010',
  'pyodide/python_stdlib.zip': '2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28',
  'canvaskit-wasm/bin/canvaskit.wasm': '25ebed8e60158c5854f8dc807b936daca21354f8bfb6a2231266b0a93812f301',
}

export async function fontAssets() {
  const files = new Map()
  for (const [path, digest] of Object.entries(binaries)) {
    files.set(basename(path), checked(path, await readFile('node_modules/' + path), digest))
  }
  const { version } = JSON.parse(await readFile('node_modules/pyodide/package.json', 'utf8'))
  const { packages } = JSON.parse(files.get('pyodide-lock.json'))
  for (const name of ['fonttools', 'brotli']) {
    const { file_name, sha256, depends } = packages[name]
    if (depends.length) throw new Error(`请核对 ${name} 的依赖`)
    const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${file_name}`
    files.set(file_name, await cached(file_name, url, sha256))
  }
  return files
}

// npm 发行包不附 Pyodide 和内嵌解释器的许可正文。随站点提供相应版本的上游源码地址。
export async function runtimeNotices() {
  const notices = await Promise.all([
    ['Pyodide', 'pyodide/pyodide', '314.0.8', '1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5'],
    ['CPython', 'python/cpython', 'v3.14.2', 'b0e25a78cffb43f4d92de8b61ccfa1f1f98ecbc22330b54b5251e7b6ba010231'],
    ['Emscripten', 'emscripten-core/emscripten', '5.0.3', '620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86'],
  ].map(async ([name, repo, tag, digest]) => {
    const url = `https://raw.githubusercontent.com/${repo}/${tag}/LICENSE`
    const license = await cached(`${name}-${tag}-LICENSE`, url, digest)
    return `${name} ${tag} · 上游源码\nhttps://github.com/${repo}/archive/refs/tags/${tag}.tar.gz\n\n${license}`
  }))
  for (const [name, data] of await fontAssets()) {
    if (!name.endsWith('.whl')) continue
    const [pkg, version] = name.split('-')
    const licenses = unzipSync(data, { filter: file => /\.dist-info\/licenses\/LICENSE/.test(file.name) })
    if (!Object.keys(licenses).length) throw new Error(`请核对 ${name} 的许可`)
    notices.push(`${pkg} ${version} · https://pypi.org/project/${pkg}/${version}/#files\n\n` +
      Object.values(licenses).map(bytes => new TextDecoder().decode(bytes)).join('\n'))
  }
  return notices.join('\n\n')
}
