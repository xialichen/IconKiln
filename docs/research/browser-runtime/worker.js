// Module worker. Dependencies are served by the same origin.
import '/node_modules/pyodide/pyodide.js'
import {run, CanvasKitInit} from '/.generated/bundle.js'
self.onmessage=async()=>{
  const start=performance.now()
  const pyRoot='/node_modules/pyodide/',skRoot='/node_modules/canvaskit-wasm/bin/'
  try{
    const [py,sk,code]=await Promise.all([
      loadPyodide({indexURL:location.origin+pyRoot}),
      CanvasKitInit({locateFile:name=>skRoot+name}),
      fetch('/fonts.py').then(r=>r.text())
    ])
    await py.loadPackage(['fonttools','brotli'])
    const loaded=performance.now()
    const {report,all,fontFiles}=run(sk,py,code)
    const finished=performance.now()
    const check=run(sk,py,code)
    for(const [name,bytes] of Object.entries(fontFiles)){
      const ref=new Uint8Array(await (await fetch('/.generated/'+name)).arrayBuffer())
      if(bytes.length!==ref.length||!bytes.every((v,i)=>v===ref[i]))throw Error('different file '+name)
    }
    self.postMessage({report,matchedFiles:Object.keys(fontFiles).length,times:[loaded-start,finished-loaded,performance.now()-finished].map(Math.round),repeat:JSON.stringify(report.all)===JSON.stringify(check.report.all),archiveBytes:all.length})
  }catch(e){self.postMessage({error:e.message,stack:e.stack?.slice(0,450)})}
}
