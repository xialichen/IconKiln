// Only the six fixed shapes below. This exercise does not accept user files.
import { Parser } from 'saxen'
import { parse, walk } from 'css-tree'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
const svg = contents => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'+contents+'</svg>'
const square='M10 10H90V90H10Z', circle='M50 10A40 40 0 1 1 49.99 10Z'
const fixtures=[
  ['search',0xf001,'<path d="'+circle+'" stroke="black" stroke-width="8" fill="none"/>'],
  ['Search',0xf007,'<path d="'+square+' M30 30V70H70V30Z"/>'],
  ['letter',0xf009,'<text x="10" y="80" font-size="74">A</text>'],
  ['gradient',0xf00c,'<defs><linearGradient id="p"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><path d="'+square+'" style="fill:url(#p)"/>'],
  ['duo',0xf010,'<path d="M10 10H50V90H10Z" fill="red"/><path d="M50 10H90V90H50Z" fill="blue"/>'],
  ['gradient2',0xf031,'<defs><linearGradient id="p"><stop stop-color="blue"/><stop offset="1" stop-color="red"/></linearGradient></defs><path d="'+square+'" style="fill:url(#p)"/>']
]
function sample(sk,[name,cp,content]) {
  const key='i'+cp.toString(16), p=new Parser(), parts=[], refs=[], ids=[], notes=[]
  const source=svg(content)
  let text=''
  p.on('warn',e=>{throw e}).on('error',e=>{throw e})
  p.on('text',(v,decode)=>{text+=decode(v)})
  p.on('openTag',(tag,get)=>{
    const a=get()
    if(a.id)ids.push('#'+a.id)
    if(tag!=='path')return
    if(a.style)walk(parse(a.style,{context:'declarationList'}),node=>{
      if(node.type==='Url'){ refs.push(node.value);notes.push('gradient-to-ink') }
      if(node.type==='Raw')throw Error('unparsed declaration')
    })
    let d=a.d
    if(a.stroke) {
      const path=sk.Path.MakeFromSVGString(d)
      const outline=path.makeStroked({width:Number(a['stroke-width'])})
      if(!outline)throw Error('empty stroke')
      d=outline.toSVGString()
      path.delete();outline.delete()
    }
    parts.push([d,a.fill==='red'?[255,0,0]:[0,0,255]])
  })
  p.parse(source)
  if(refs.some(ref=>!ids.includes(ref)))throw Error('unresolved paint')
  if(text==='A')notes.push('no-font-outline')
  // Only these fixed fixtures have a single internal id. No general rewriting is attempted.
  const body=source.replace('id="p"','id="'+key+'p"').replace('url(#p)','url(#'+key+'p)')
  return {name,key,cp,parts,svg:body,notes}
}
function archive(rows,result,skip='') {
  const files={}, icons=rows.map(({name,cp,svg})=>({name,cp,svg}))
  for(const row of icons)files['svg/'+row.name+'-U0x'+row.cp.toString(16).toUpperCase()+'.svg']=strToU8(row.svg)
  files['icons.json']=strToU8(JSON.stringify(icons))
  let css='', body=''
  for(const [format,b64] of Object.entries(result.data)) {
    if(format===skip)continue
    files['font/fonts/test.'+format]=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
    css+='@font-face{font-family:kiln'+format+';src:url(fonts/test.'+format+')} .'+format+'{font:68px kiln'+format+'}\n'
    body+='<div>'+format+'<div class="'+format+'">'+icons.map(i=>'<span title="'+i.name+'" class="icon-'+i.name+'"></span>').join('')+'</div></div>'
  }
  for(const i of icons)css+='.icon-'+i.name+'::before{content:"\\'+i.cp.toString(16)+'"}\n'
  files['font/style.css']=strToU8(css)
  files['font/demo.html']=strToU8('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="./style.css">'+body)
  const zip=zipSync(files,{level:3})
  const read=unzipSync(zip)
  const data=JSON.parse(strFromU8(read['icons.json']))
  const keys=Object.keys(read)
  if(data.length!==rows.length || keys.filter(k=>k.startsWith('svg/')).length!==rows.length)throw Error('scope mismatch')
  if(new Set(keys.map(k=>k.toLowerCase())).size!==keys.length)throw Error('portable filename conflict')
  for (const r of rows)if(!strFromU8(read['font/style.css']).includes('.icon-'+r.name+'::before'))throw Error('CSS class')
  if(skip && strFromU8(read['font/style.css']).includes('test.'+skip))throw Error('missing font in CSS')
  if(data.some((i,j)=>i.cp!==rows[j].cp||i.svg!==strFromU8(read[keys.find(k=>k.startsWith('svg/'+i.name+'-'))])))throw Error('scope drift')
  return zip
}
export function run(sk,py,code) {
  const rows=fixtures.map(x=>sample(sk,x))
  for(const i of [3,5]){
    const r=rows[i]
    if(!r.notes.length||!r.svg.includes('id="'+r.key+'p"')||!r.svg.includes('url(#'+r.key+'p)'))throw Error('paint identity')
  }
  if(!rows[2].notes.length||!rows[2].svg.includes('>A</text>')||rows[3].key===rows[5].key)throw Error('fixture invariant')
  const picked=[rows[1],rows[0]]
  py.globals.set('sample_rows',JSON.stringify([rows,picked]))
  const [full,subset]=JSON.parse(py.runPython(code))
  const all=archive(rows,full), some=archive(picked,subset), partial=archive(rows,full,'otf')
  const files=unzipSync(all)
  const fontFiles=Object.fromEntries(Object.entries(files).filter(([name])=>name.startsWith('font/')))
  return {all,fontFiles,report:{all:full.tables,subset:subset.tables,zip:[all.length,some.length,partial.length],notes:rows.flatMap(r=>r.notes)}}
}
