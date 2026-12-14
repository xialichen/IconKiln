const out=document.querySelector('#result')
const line=(name,value)=>out.textContent+=name+' '+JSON.stringify(value)+'\n'
const assert=(v,k)=>{if(!v)throw Error(k)}
const req=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)})
const completed=t=>new Promise((ok,bad)=>{t.oncomplete=()=>ok('commit');t.onabort=()=>ok('abort');t.onerror=()=>bad(t.error)})
let key=null,active=null
const set=v=>{key=v;document.querySelector('#key').textContent=key?'本页已填示例值':'本页无凭据'}
const clear=()=>{active?.abort();set(null)}
document.querySelector('#set').onclick=()=>set('synthetic-only')
document.querySelector('#drop').onclick=document.querySelector('#change').onclick=clear
window.addEventListener('pagehide',clear)
window.addEventListener('pageshow',e=>{if(e.persisted)clear();line('显示页面',{cached:e.persisted,hasKey:!!key})})
const frame=src=>new Promise((ok,bad)=>{
  const f=document.createElement('iframe');f.src=src;f.hidden=src.includes('tab.')
  f.onload=()=>ok(f);f.onerror=bad;document.querySelector('#demo').appendChild(f)
})
async function storage(){
  const f=await frame('/tab.html')
  const name='kiln-research-131',open=indexedDB.open(name,1)
  open.onupgradeneeded=()=>open.result.createObjectStore('projects')
  const a=await req(open), b=await req(f.contentWindow.indexedDB.open(name,1))
  const read=(db,id='study')=>req(db.transaction('projects').objectStore('projects').get(id))
  const transact=(db,op)=>{const t=db.transaction('projects','readwrite');const p=completed(t);op(t.objectStore('projects'),t);return p}
  const session={address:'http://127.0.0.1:43184/text/v1',model:'fixture',permissionFor:'study'}
  const last=await read(a,'connection')
  await transact(a,s=>{s.put({rev:1,count:28},'study');s.put(session,'connection')})
  const snapshotA=await read(a),snapshotB=await read(b)
  const update=(db,base,cancel=false)=>transact(db,(s,t)=>{
    const r=s.get('study'); r.onsuccess=()=>{
      if(!r.result||r.result.rev!==base.rev){t.abort();return}
      const w=s.put({rev:base.rev+1,count:base.count+1},'study')
      if(cancel)w.onsuccess=()=>t.abort()
    }
  })
  const race=await Promise.all([update(a,snapshotA),update(b,snapshotB)])
  assert(race.sort().join()==='abort,commit','concurrent write')
  const stored=await read(b),page={...stored,count:stored.count+1}
  assert(await update(a,stored,true)==='abort','forced rollback')
  const backup=JSON.parse(JSON.stringify(page))
  const saved=await read(a)
  assert(saved.count===29&&backup.count===30,'backup')
  await transact(a,s=>{s.put(backup,'copy');s.delete('study')})
  assert(await update(b,stored)==='abort'&&!(await read(a)),'delete conflict')
  const restored=await read(a,'copy')
  assert(restored.count===30,'copy')
  line('IndexedDB',{sameConnection:JSON.stringify(last)===JSON.stringify(session),twoWriters:race,stored:saved.count,copy:restored.count,staleWrite:'blocked'})
  b.close();a.close();f.remove()
}
const img=()=>{const c=document.createElement('canvas');c.width=c.height=20
 const ctx=c.getContext('2d');ctx.fillRect(5,5,10,10)
 return {role:'user',content:[{type:'text',text:'sample-A'},{type:'image_url',image_url:{url:c.toDataURL('image/png')}}]}}
async function chat(){
  const readStats=()=>fetch('/counts',{cache:'no-store'}).then(x=>x.json())
  const before=await readStats(),record=[]
  const call=async(mode,signal)=>{
    const url='http://127.0.0.1:43184/'+mode+'/v1/chat/completions'
    const body={model:'fixture',messages:[mode==='image'?img():{role:'user',content:'sample'}]}
    if(['tool','both'].includes(mode))body.tools=[{type:'function',function:{name:'read_icon',parameters:{type:'object',properties:{id:{type:'string'}},required:['id']}}}]
    const send=async()=>{
      const r=await fetch(url,{method:'POST',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},referrerPolicy:'no-referrer',signal,body:JSON.stringify(body)})
      if(!r.ok)return {status:r.status}
      return (await r.json()).choices[0].message
    }
    let response=await send()
    if(response.tool_calls){
      const t=response.tool_calls[0]
      assert(t.function.name==='read_icon'&&JSON.parse(t.function.arguments).id==='sample-A','tool mismatch')
      body.messages.push(response,{role:'tool',tool_call_id:t.id,content:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>'})
      if(mode==='both')body.messages.push(img())
      response=await send()
    }
    return response.status||response.content
  }
  for(const mode of ['text','tool','image','both','badauth','reject','noheader','redirect','late']){
    set('synthetic-only');active=new AbortController()
    if(mode==='late')setTimeout(clear,130)
    try{record.push([mode,await call(mode,active.signal)])}
    catch(e){record.push([mode,e.name])}
  }
  clear()
  const after=await readStats(),posts={}
  for (const k of ['text','tool','image','both','reject','noheader','redirect','unexpected','late']){
    posts[k]=(after['POST '+k]||0)-(before['POST '+k]||0)
  }
  line('接口状态',record);line('模拟服务收到 POST 次数',posts)
  assert(record.slice(0,4).every(x=>x[1]==='sample accepted')&&record[4][1]===401,'chat')
  assert(record.slice(5,8).every(x=>x[1]==='TypeError')&&record[8][1]==='AbortError','blocked')
  assert(!posts.reject&&posts.noheader===1&&!posts.unexpected&&posts.both===2,'transport')
  assert(!key&&!JSON.stringify(record).includes('synthetic-only'),'credential state')
}
async function fontWorker(){
  const w=new Worker('/worker.js',{type:'module'})
  const r=await new Promise((ok,bad)=>{w.onmessage=e=>ok(e.data);w.onerror=e=>bad(Error(e.message||'worker error')) ; w.postMessage('start')})
  w.terminate()
  line('Worker',r)
  assert(!r.error&&r.matchedFiles===6&&Object.values(r.report.all).every(v=>v.layers===2&&v.map===6)&&Object.values(r.report.subset).every(v=>v.map===2)&&r.repeat,'font build')
}
async function demo(){
  const doc=(await frame('/.generated/font/demo.html')).contentDocument
  const cps=[0xf001,0xf007,0xf009,0xf00c,0xf010,0xf031]
  for(const type of ['ttf','otf','woff','woff2']){
    const font='100px kiln'+type
    const faces=await doc.fonts.load(font,String.fromCodePoint(...cps))
    assert(faces.length===1&&faces[0].status==='loaded',type+' load')
    const c=doc.createElement('canvas');c.width=120;c.height=120;doc.body.appendChild(c);c.hidden=true
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.font=font
    const data=cps.map(cp=>{
      ctx.clearRect(0,0,120,120);ctx.fillText(String.fromCodePoint(cp),0,85)
      const pixels=ctx.getImageData(0,0,120,120).data
      let ink=0,red=0,blue=0
      for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>128){ink++;if(pixels[i]>180&&pixels[i+2]<70)red++;if(pixels[i+2]>180&&pixels[i]<70)blue++}
      return [ink,pixels[(120*50+50)*4+3],red,blue]
    })
    line(type+' 像素样本［着墨、中心透明度、红、蓝］',data)
    assert(data[0][0]&&data[0][1]===0&&data[1][0]&&data[1][1]===0&&!data[2][0]&&data[3][0]&&data[4][2]&&data[4][3],type+' raster')
  }
}
async function toolPolicy(){
  // Read permission is re-checked after preparing a reference, before submission.
  const selected={project:'study',service:'fixture',epoch:1,granted:true}
  const allowedIds=new Set(['sample-A']),sent=[],completed=['first']
  let activeTask={...selected}
  async function simulate(ref,between){
    const valid=()=>selected.granted && selected.project===activeTask.project &&
      selected.service===activeTask.service && selected.epoch===activeTask.epoch && allowedIds.has(ref)
    if(!valid())return
    await between()
    if(valid())sent.push(ref)
  }
  await simulate('not-in-project',()=>{})
  await simulate('sample-A',()=>{selected.granted=false;selected.epoch++})
  selected.granted=true
  await simulate('sample-A',()=>{})
  activeTask={...selected}
  await simulate('sample-A',()=>{selected.project='other'})
  assert(!sent.length&&completed.length===1,'stale tool result')
  line('授权检查样本',{sent:sent.length,kept:completed.length})
}
async function start(){
  set(null)
  const failed=[]
  for(const fn of [storage,chat,toolPolicy,fontWorker,demo]){
    try{await fn()}catch(e){failed.push(fn.name);line('未通过 '+fn.name,e.message)}
  }
  line('结束',failed.length?failed:'通过')
}
window.addEventListener('load',start,{once:true})
