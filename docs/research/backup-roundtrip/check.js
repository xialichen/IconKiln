// Decision fixture only. No file picker, user data or network access.
// Validates one tiny synthetic format. It is NOT a general JSON or SVG parser.
const out=document.querySelector('#report')
let passed=0
function ok(label,test){
  if(!test) throw Error(label)
  out.textContent+='通过  '+label+'\n'; passed++
}
function requireSample(value,why){ if(!value)throw Error(why) }
const clone=structuredClone
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const kinds=['iconkiln.project','iconkiln.icons']
const drawings=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M1 1H7V7Z"/></svg>',
'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3"/></svg>']
function icon(n){
  return {id:'id'+n,name:n===1?'search':n===2?'Search':'sample'+n,cp:0xf000+n,marked:n===1||n===2,svg:drawings[n%2]}
}
const synthetic={key:'key-placeholder',grant:'grant-placeholder',prompt:'prompt-placeholder',
  candidate:'candidate-placeholder',selection:'selection-placeholder',connection:'connection-placeholder'}
function page(total){
  const current=Array.from({length:total},(_,i)=>icon(i+1))
  const before=clone(current);before[0].name='previous'
  const redo=clone(current);redo[0].svg=drawings[0]
  const branch=[...clone(before),icon(38)]
  return {name:'官网',settings:{css:true,suffix:true},current,
    // id37 has been deleted and is absent even from the retained history.
    // id38 exists only on a different branch.
    owners:[...current,icon(37),icon(38)].map(i=>[i.id,i.cp]),
    history:{head:'b',nodes:[
      {id:'a',parent:null,items:before},{id:'b',parent:'a',items:clone(current)},
      {id:'c',parent:'b',items:redo},{id:'d',parent:'a',items:branch}
    ]}}
}
function encode(p){
  const rows=list=>list.map(({id,name,cp,marked,svg})=>({id,name,cp,marked,svg}))
  const {name,settings:{css,suffix},owners,current,history:{head,nodes}}=p
  return JSON.stringify({kind:kinds[0],version:1,
    project:{name,settings:{css,suffix},current:rows(current),owners:owners.map(([id,cp])=>[id,cp])},
    history:{head,nodes:nodes.map(({id,parent,items})=>({id,parent,items:rows(items)}))}})
}
const unique=a=>new Set(a).size===a.length
function validRows(rows,owners){
  return Array.isArray(rows)&&['id','name','cp'].every(k=>unique(rows.map(i=>i[k])))&&
  rows.every(i=>typeof i.name==='string'&&i.name.trim()&&typeof i.marked==='boolean'&&
    owners.has(i.id)&&owners.get(i.id)===i.cp&&drawings.includes(i.svg))
}
function checkCurrent(p){
  requireSample(p.name&&typeof p.settings.css==='boolean'&&typeof p.settings.suffix==='boolean','metadata')
  const map=new Map(p.owners)
  requireSample(map.size===p.owners.length&&unique([...map.values()])&&
    p.owners.every(([id,cp])=>typeof id==='string'&&id&&Number.isSafeInteger(cp)&&cp>=0xe000&&cp<=0xf8ff),'owners')
  requireSample(validRows(p.current,map),'current')
  return map
}
function checkHistory(p,h,map){
  const seen=new Map()
  // The test uses topologically sorted snapshots, not a production encoding.
  for(const node of h.nodes){
    requireSample(node.id&&!seen.has(node.id)&&(node.parent===null||seen.has(node.parent))&&
      validRows(node.items,map),'history')
    seen.set(node.id,node.items)
  }
  requireSample(same(seen.get(h.head),p.current),'head')
}
function decode(text){
  const file=JSON.parse(text)
  requireSample(file.kind===kinds[0],'kind')
  requireSample(file.version===1,'version')
  const owners=checkCurrent(file.project)
  checkHistory(file.project,file.history,owners)
  return {...file.project,history:file.history}
}
function exportsFor(p,marked){
  return p.current.filter(i=>i.marked===marked).map(i=>[
    i.name+(p.settings.suffix?'-U0x'+i.cp.toString(16).toUpperCase():'')+'.svg',
    p.settings.css?'icon-'+i.name:null,i.cp,i.svg])
}
function reject(text,reason){
  try{decode(text);return false}catch(e){return e.message===reason}
}
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
const name='kiln-json-study-'+crypto.randomUUID()
function open(version,upgrade=()=>{},blocked=()=>{}){
  const r=indexedDB.open(name,version)
  r.onupgradeneeded=()=>upgrade(r.result,r.transaction)
  r.onblocked=blocked
  return req(r)
}
function write(db,id,p,abort=false){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['projects','states','history'],'readwrite')
    tx.oncomplete=()=>resolve('commit')
    tx.onabort=()=>resolve('abort')
    const {name,settings,owners,current,history}=p
    tx.objectStore('projects').add({id,name,settings,revision:1},id)
    tx.objectStore('states').add({owners,current},id)
    const last=tx.objectStore('history').add(history,id)
    if(abort)last.onsuccess=()=>tx.abort()
  })
}
async function read(db,id){
  const tx=db.transaction(['projects','states','history'])
  const [meta,data,history]=await Promise.all(['projects','states','history'].map(k=>req(tx.objectStore(k).get(id))))
  if(!meta&&!data&&!history)return null
  requireSample(meta&&data&&history,'partial write')
  return {...meta,...data,history}
}
async function run(){
  const sample=page(24)
  // Reject leaks anywhere in the serialized sample, including every history entry.
  for(const obj of [sample,sample.settings,sample.current[0],sample.history,
    sample.history.nodes[0],sample.history.nodes[0].items[0]])Object.assign(obj,synthetic)
  const text=encode(sample)
  const file=await new Blob([text],{type:'application/json'}).text()
  const imported=decode(file)
  ok('24 枚经过 JSON 和 Blob 往返，排除密钥、连接、查库授权、提示词、候选和临时选择',
     Object.values(synthetic).every(v=>!file.includes(v))&&same(imported,page(24)))
  ok('已标记 2 枚，未标记 22 枚，文件名、类名和码位未改变',
     [true,false].every(m=>same(exportsFor(imported,m),exportsFor(sample,m)))&&
     exportsFor(imported,true).length===2&&exportsFor(imported,false).length===22&&
     exportsFor(imported,true)[0][0]==='search-U0xF001.svg'&&exportsFor(imported,true)[1][1]==='icon-Search')
  const bundle={kind:kinds[1],version:1,icons:imported.current.filter(i=>i.marked).map(({name,cp,svg})=>({name,cp,svg}))}
  ok('随包文件含选中范围内的 2 枚，不能当作项目恢复',
     bundle.icons.length===2&&reject(JSON.stringify(bundle),'kind')&&!JSON.stringify(bundle).includes('sample3'))
  const wrong=(change,reason)=>{const f=JSON.parse(file);change(f);return reject(JSON.stringify(f),reason)}
  ok('未知版本、当前重名、损坏图形和码位冲突均被识别',
     wrong(f=>f.version=88,'version')&&wrong(f=>f.project.current[1].name='search','current')&&
     wrong(f=>f.project.current[0].svg='invalid','current')&&
     wrong(f=>f.project.owners[1][1]=0xf001,'owners')&&wrong(f=>f.project.current[0].cp=0xf025,'current'))
  ok('旧图损坏、分支码位归属错误、历史位置错误和历史循环均阻止完整恢复',
    wrong(f=>f.history.nodes[0].items[0].svg='invalid','history')&&
    wrong(f=>f.history.nodes[3].items.at(-1).cp=0xf025,'history')&&
    wrong(f=>f.history.head='a','head')&&wrong(f=>f.history.nodes[0].parent='d','history'))
  const visit=imported.history.nodes.map(n=>n.items)
  const taken=new Set(imported.owners.map(entry=>entry[1]))
  const choose=()=>{let cp=0xf025;while(taken.has(cp))cp++;return cp}
  ok('撤销、重做、切分支后，已删除和仅在其他分支出现的码位均不分给新图标',
    visit[0][0].name==='previous'&&visit[1][0].name==='search'&&visit[2][0].svg!==visit[1][0].svg&&
    visit[3].at(-1).cp===0xf026&&visit.every(rows=>rows[0].cp===0xf001&&choose()===0xf027))
  // A fictitious later format; no public v2 exists.
  const later=JSON.parse(file)
  later.version=2
  later.project.options=later.project.settings
  delete later.project.settings
  ok('模拟后续版本无损迁移，原始 v1 文件不变，v1 读取器拒绝模拟 v2',
    text===file&&reject(JSON.stringify(later),'version')&&same(later.project.options,imported.settings)&&
    same(later.project.owners,imported.owners)&&same(later.history,imported.history)&&
    same(later.project.current,imported.current))
  const stores=['projects','states','history','grants']
  let db=await open(1,d=>stores.forEach(k=>d.createObjectStore(k)))
  const orig=page(30),id=crypto.randomUUID()
  await write(db,id,orig)
  await req(db.transaction('grants','readwrite').objectStore('grants').add(true,id))
  const dest=crypto.randomUUID()
  const state=await write(db,dest,{...imported,name:'官网（恢复副本）'})
  const restored=await read(db,dest)
  const noGrant=await req(db.transaction('grants').objectStore('grants').get(dest))
  ok('已有 30 枚，恢复成独立的 24 枚副本，标识独立且无查库授权',
    state==='commit'&&restored.id!==id&&restored.current.length===24&&!noGrant&&
    encode(await read(db,id))===encode(orig)&&same(restored.history,imported.history))
  const rollbackId=crypto.randomUUID()
  ok('三个对象仓最后一次写入成功后中止事务，没有残留半个项目',
    await write(db,rollbackId,imported,true)==='abort'&&await read(db,rollbackId)===null&&
    encode(await read(db,id))===encode(orig))
  const unsaved=page(30)
  const savedId=crypto.randomUUID()
  await write(db,savedId,page(29))
  const fail=db.transaction('states','readwrite')
  const failed=new Promise(resolve=>{fail.onabort=()=>resolve(true);fail.oncomplete=()=>resolve(false)})
  fail.objectStore('states').put({owners:unsaved.owners,current:unsaved.current},savedId).onsuccess=()=>fail.abort()
  const rolledBack=await failed
  const backup=encode(unsaved)
  const recovery=crypto.randomUUID()
  await write(db,recovery,decode(backup))
  ok('中止保存后本机仍为 29 枚，页面备份恢复 30 枚',
    rolledBack&&(await read(db,savedId)).current.length===29&&encode(await read(db,recovery))===backup)
  const memoryOnly=encode(page(5)),tempId=crypto.randomUUID()
  await write(db,tempId,decode(memoryOnly))
  ok('仅在内存中的临时项目可恢复，原 30 枚不变',
    encode(await read(db,tempId))===memoryOnly&&encode(await read(db,id))===encode(orig))
  // Use independent connections to model an old page temporarily retaining the database.
  let versionChanged=false,wasBlocked=false,aborted=false
  db.onversionchange=()=>{versionChanged=true}
  try{
    await open(2,(d,tx)=>{
      d.createObjectStore('next')
      tx.objectStore('projects').put({name:'interrupted'},id).onsuccess=()=>tx.abort()
    },()=>{wasBlocked=true;db.close()})
  }catch(e){aborted=e.name==='AbortError'}
  db=await open(1)
  ok('旧连接阻塞升级，释放后模拟升级中止，结构和原数据一起回滚',
    versionChanged&&wasBlocked&&aborted&&db.version===1&&!db.objectStoreNames.contains('next')&&
    encode(await read(db,id))===encode(orig))
  db.close()
  db=await open(2,d=>d.createObjectStore('next'))
  const oldFileId=crypto.randomUUID()
  await write(db,oldFileId,decode(file))
  ok('数据库升级至 2 后仍可读取备份 v1，数据库未降级，文件未改写',
    db.version===2&&db.objectStoreNames.contains('next')&&encode(await read(db,oldFileId))===file&&backup===encode(unsaved))
  db.close()
  await req(indexedDB.deleteDatabase(name))
  out.textContent+='完毕  '+passed+' 项，已移除本次独立测试库。'
}
run().catch(e=>{out.textContent+='未通过  '+e.message+'\n'+e.stack})
