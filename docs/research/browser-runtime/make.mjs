import fs from 'node:fs'
import {build} from 'esbuild'
import {loadPyodide} from 'pyodide'
import CanvasKitInit from 'canvaskit-wasm'
import {unzipSync} from 'fflate'
import {run} from './fixture.mjs'
await build({stdin:{contents:"export {run} from './fixture.mjs';export {default as CanvasKitInit} from 'canvaskit-wasm'",resolveDir:process.cwd()},bundle:true,format:'esm',external:['fs','path','url','node:*'],outfile:'.generated/bundle.js'})
const py=await loadPyodide()
await py.loadPackage(['fonttools','brotli'])
const sk=await CanvasKitInit()
const {all,report}=run(sk,py,fs.readFileSync('fonts.py','utf8'))
console.log(JSON.stringify(report))
fs.writeFileSync('.generated/all.zip',all)
for(const [name,body] of Object.entries(unzipSync(all))){
  if(!/^font\/(demo\.html|style\.css|fonts\/test\.(ttf|otf|woff2?))$/.test(name))continue
  fs.mkdirSync('.generated/font/fonts',{recursive:true})
  fs.writeFileSync('.generated/'+name,body)
}
