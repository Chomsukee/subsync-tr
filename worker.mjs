import {parse,fit,render,overlap,ass,readable} from './timing.mjs'
const sources=['opensubtitles-v3.strem.io','tr-altyazi.altyazi.workers.dev']
const manifest={id:'org.subsync.tr.community',version:'1.2.0',name:'SubSync TR',description:'Türkçe altyazı • Sürüm ve zamanlama kontrolü',resources:['subtitles'],types:['movie','series'],catalogs:[],idPrefixes:['tt']}
const safe=u=>u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
 (sources.includes(u.hostname)||/(^|\.)(strem\.io|stremio\.com|opensubtitles\.(org|com))$/.test(u.hostname))
async function bytes(url,net){
 let u=new URL(url)
 const signal=AbortSignal.timeout(4200)
 for(let i=0;i<4;i++){
  if(!safe(u))throw Error('host')
  const r=await net(u,{redirect:'manual',signal})
  if(r.status>=300&&r.status<400&&r.headers.has('location')){
   await r.body?.cancel()
   u=new URL(r.headers.get('location'),u)
   continue
  }
  if(!r.ok||!r.body)throw Error('http')
  return await limited(r.body)
 }
 throw Error('redirect')
}
async function limited(stream){
 const reader=stream.getReader(),parts=[]
 let total=0
 while(true){
  const {value,done}=await reader.read()
  if(done)break
  total+=value.length
  if(total>2000000){await reader.cancel();throw Error('size')}
  parts.push(value)
 }
 return new Uint8Array(await new Blob(parts).arrayBuffer())
}
// Reuse only exact URLs within this transport and title. Never cache failed responses.
const caches=new WeakMap()
function cacheFor(net){
 if(!caches.has(net))caches.set(net,new Map())
 return caches.get(net)
}
function remember(net,key,value){
 const c=cacheFor(net)
 if(c.size>=60)c.delete(c.keys().next().value)
 c.set(key,{value,until:Date.now()+1800000})
}
function previous(net,key){
 const c=cacheFor(net),hit=c.get(key)
 if(hit&&hit.until>Date.now())return hit.value
 c.delete(key)
}
async function track(item,net){
 const key=item.scope+'|'+item.url
 const saved=previous(net,key)
 if(saved)return saved
 try{
  let data=await bytes(item.url,net)
  if(data[0]===31&&data[1]===139)data=await limited(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')))
  let text=new TextDecoder().decode(data)
  if(text.includes('\ufffd'))text=new TextDecoder('windows-1254').decode(data)
  const rows=parse(text)
  if(rows.length>=3&&rows.length<=5000){remember(net,key,rows);return rows}
 }catch{}
 return []
}
const norm=s=>String(s||'').toLowerCase().replace(/\.(mp4|avi|mkv|srt|vtt|webm)$/,'').replace(/[^a-z0-9]+/g,'')
export function rank(sub,extra){
 const name=norm(extra.get('filename')),hash=extra.get('videoHash')
 const subtitleName=String(sub.subtitleFileName||'').replace(/(?:[._ -](?:eng|en|tur|tr))?\.(srt|vtt|ass)$/i,'')
 const releases=[sub.filename,sub.fileName,sub.release,sub.label,sub.movieReleaseName,subtitleName].map(norm)
 if(hash&&sub.videoHash?.toLowerCase()===hash.toLowerCase())return 100
 if(name.length>=10&&releases.includes(name))return 90
 const release=norm(sub.movieReleaseName),group=norm(sub.releaseGroup)
 if(group.length>=2&&release.length>=16&&release.endsWith(group)&&name.endsWith(release))return 90
 if(name.length>=14&&group.length>=3&&name.endsWith(group)&&release.length>6)return 45
 if(name.length>=14&&releases.some(r=>r.includes(name)))return 30
 return 0
}
export function format(s){
 if(/blu(?:e)?[ ._-]?ray|bd[ ._-]?(?:remux|rip|25|50|66|100)|br[ ._-]?rip|uhd[ ._-]?remux|(?:^|[^a-z0-9])bd(?:720|1080|2160)p/i.test(s))return 'BluRay'
 if(/web[ ._-]?(dl|rip)|hmax|amzn|netflix|dsnp/i.test(s))return 'WEB'
 if(/(?:^|[^a-z0-9])remux(?:$|[^a-z0-9])/i.test(s))return 'BluRay'
 if(/hdcam|camrip|telesync|hdts/i.test(s))return 'CAM'
 return ''
}
export function order(list,type,name){
 const explicit=String(name).match(/(?:^|[ ._-])(23[.,]976|24|25|29[.,]97|30)\s*fps/i)
 const videoFormat=format(name)
 const exact=list.find(x=>x.score>=90&&x.fps)
 const votes=new Map()
 for(const x of list)if(x.fps&&!x.forced&&x.fmt!=='CAM')votes.set(x.fps,(votes.get(x.fps)||0)+1)
 const common=[...votes].sort((a,b)=>b[1]-a[1])[0]?.[0]
 const target=explicit?Math.round(Number(explicit[1].replace(',','.'))*1000):exact?.fps||
   (type==='movie'&&votes.has(23976)&&(common===23976||/upscale|4320p|2160p|bluray/i.test(name)||((votes.get(23976)||0)>=(votes.get(25000)||0)&&common===25000))?23976:common)
 for(const x of list){
  x.priority=(x.score>=90?500:0)+x.score+(x.fps&&target?(x.fps===target?70:-40):0)
    +(videoFormat&&x.fmt===videoFormat?24:0)+(x.fmt==='BluRay'&&/upscale|4320p/i.test(name)?10:0)
    -(x.forced?1000:0)-(x.fmt==='CAM'?300:0)
 }
 return list.sort((a,b)=>b.priority-a.priority)
}
async function lookup(type,id,extras,net){
 const root='/subtitles/'+type+'/'+id
 const extra=new URLSearchParams(extras)
 const pending=Promise.all(sources.map(async(host,index)=>{
  try{
   const path=root+'.json'
   const key='list|'+host+root
   let entries=[]
   try{
    const json=JSON.parse(new TextDecoder().decode(await bytes('https://'+host+path,net)))
    if(Array.isArray(json.subtitles))entries=json.subtitles.slice(0,1500)
   }catch{}
   const saved=previous(net,key)||[]
   if(!entries.length)entries=saved
   else{
    const fresh=entries
    // An intermittent missing listing may be reused only with its cached payload.
    entries=entries.concat(saved.filter(s=>s?.url&&previous(net,root+'|'+s.url)&&!fresh.some(x=>x?.url===s.url)))
    if(!saved.length||entries.length===fresh.length)remember(net,key,fresh)
   }
   return entries.flatMap(s=>{
    try{
     const lang=String(s.lang).toLowerCase().split(/[-_ ]/)[0]
     if(!safe(new URL(s.url))||!['tur','tr','eng','en'].includes(lang))return []
     const info=[s.subtitleFileName,s.movieReleaseName,s.label,s.releaseFormat,s.filename,s.fileName,s.release,s.releaseGroup].join(' ')
     if(type==='series'){
      const [,season,episode]=id.split(':').map(Number)
      if((+s.season>0&&+s.season!==season)||(+s.episode>0&&+s.episode!==episode))return []
      const ep=info.match(/\bS(\d{1,3})E(\d{1,4})\b/i)
      if(ep&&(+ep[1]!==season||+ep[2]!==episode))return []
     }
     const fps=Number(s.fpsMilli)||Math.round(Number(s.fps)*1000)||0
     return [{scope:root,url:s.url,tr:lang.startsWith('t'),score:rank(s,extra),source:index,fps,info,fmt:format(info),forced:/\bforced\b/i.test(info)}]
    }catch{return []}
   })
  }catch{return []}
 }))
 const lists=await pending
 const all=lists.flat().sort((a,b)=>b.score-a.score)
 const unique=all.filter((x,i)=>all.findIndex(y=>y.url===x.url)===i)
 const ordered=order(unique,type,extra.get('filename')||'' )
 const name=extra.get('filename')||''
 const fmt=format(name)
 const fps=Number((name.match(/(23[.,]976|24|25|30)\s*fps/i)?.[1]||'').replace(',','.'))*1000
 const is4k=s=>/\b(uhd|2160p|4k)\b/i.test(s)
 const cut=s=>/extended|director.?s[ ._-]?cut|unrated|theatrical|final[ ._-]?cut|remastered|redux/i.exec(s)?.[0]?.toLowerCase().replace(/[^a-z]/g,'')||''
 const refs=ordered.filter(x=>!x.tr&&!x.forced&&x.fmt!=='CAM'&&(x.score>=90||cut(x.info)===cut(name)))
 for(const x of refs){
  x.compatible=!!((fmt?x.fmt===fmt:true)&&(!fps||x.fps===fps))
  x.weight=(x.score>=90?1000:0)+x.score+(x.compatible?100:0)+(is4k(name)&&is4k(x.info)?55:0)+(fps&&x.fps===fps?80:0)+(x.fps?10:0)
 }
 refs.sort((a,b)=>b.weight-a.weight)
 const selected=refs.slice(0,2)
 for(const predicate of [x=>x.fps&&!selected.some(y=>x.fps===y.fps)&&x.compatible,x=>x.fmt&&!selected.some(y=>x.fmt===y.fmt),()=>true,()=>true]){
  if(selected.length>=6)break
  const next=refs.find(x=>!selected.includes(x)&&predicate(x))
  if(next)selected.push(next)
 }
 const variants=ordered.filter(x=>x.tr&&!x.forced&&x.fmt!=='CAM'&&(x.score>=90||!cut(x.info)||cut(x.info)===cut(name)))
 return {tur:variants,refs:selected,reserve:refs.filter(x=>!selected.includes(x)).slice(0,3),all:unique.filter(x=>x.tr&&!x.forced)}
}
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, OPTIONS','access-control-allow-headers':'*','cache-control':'no-store'}
const reply=(obj,status=200)=>Response.json(obj,{status,headers:cors})
const vtt=(body,mode)=>new Response(body,{headers:{...cors,'content-type':'text/vtt; charset=utf-8','x-subsync':mode}})
const recent=new Map(), verified=new Map()
export async function handle(req,net=fetch){
 if(req.method==='OPTIONS')return new Response(null,{headers:cors})
 if(req.method!=='GET')return reply({},405)
 const u=new URL(req.url)
 if(u.pathname==='/manifest.json')return reply(manifest)
 const hint=u.pathname.match(/^\/source\/([a-f0-9]{24})(\/fixed\/.*)$/)
 if(hint)u.pathname=hint[2]
 const lock=u.pathname.match(/^\/fixed\/([a-f0-9]{24})\/([0-9.-]+)\/([0-9.]+)\/([a-z0-9]+)(\/track\/.*)$/)
 if(lock){
  u.pathname=lock[5]
  for(const [i,k] of ['pin','ms','rate','mode'].entries())u.searchParams.set(k,lock[i+1])
  const cached=recent.get(lock[1])
  if(cached&&cached.until>Date.now()&&net===fetch&&Number(lock[3])>=.95&&Number(lock[3])<=1.05&&Math.abs(Number(lock[2]))<=91000)
   return serve(cached.rows,{shift:Number(lock[2]),scale:Number(lock[3])},lock[4],u.pathname.endsWith('.ass')?'ass':'vtt')
 }
 const m=u.pathname.match(/^\/(subtitles|track)\/(movie|series)\/([^/]+?)(?:\/([^/]*))?\.(json|vtt|ass)$/)
 if(!m||u.href.length>3000||(m[1]==='track')!==(m[5]!=='json'))return reply({},404)
 let id
 try{id=decodeURIComponent(m[3])}catch{return reply({},400)}
 if(!(m[2]==='movie'?/^tt\d{5,12}$/:/^tt\d{5,12}:\d{1,4}:\d{1,5}$/).test(id))return reply({subtitles:[]})
 const extra=new URLSearchParams(m[4]||u.search)

 const {tur,refs,all,reserve}=await lookup(m[2],id,m[4]||u.search,net)

 if(lock&&hint){
  const key=hint[1]
  for(const x of all)if(await digest({rows:x.url})===key){tur.splice(0,tur.length,x);break}
 }

 if(!tur.length)return m[1]==='subtitles'?reply({subtitles:[]}):reply({},404)
 const picks=tur.slice(0,3)
 for(const test of [x=>x.fmt&&x.fmt!==tur[0].fmt,x=>x.source!==tur[0].source,x=>x.fps&&x.fps!==tur[0].fps&&x.fmt!=='CAM',()=>true,()=>true,()=>true]){
  if(picks.length>=10)break
  const next=tur.find(x=>!picks.includes(x)&&test(x))
  if(next)picks.push(next)
 }
 const results=await Promise.all([...picks,...(lock?[]:refs)].map(async item=>({...item,rows:await track(item,net)})))
 if(!lock&&reserve.length&&!results.some(x=>!x.tr&&x.rows.length>=40)){
  results.push(...await Promise.all(reserve.map(async item=>({...item,rows:await track(item,net)}))))
 }
 if(!lock&&tur.length>picks.length){
  const ts=results.filter(x=>x.tr&&x.rows.length)
  if(ts.length<2||ts.every(x=>overlap(ts[0].rows,x.rows)>=.985)){
   const more=tur.filter(x=>!picks.includes(x)).slice(0,5)
   results.push(...await Promise.all(more.map(async item=>({...item,rows:await track(item,net)}))))
  }
 }
 const usable=results.filter(x=>x.rows.length)
 let pool=usable.filter(x=>x.tr)

 if(!pool.length)return m[1]==='subtitles'?reply({subtitles:[]}):reply({},502)
 const english=distinct(usable.filter(x=>!x.tr))
 async function digest(x){
  const data=new TextEncoder().encode(JSON.stringify(x.rows))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('')
 }
 if(m[1]==='track'&&u.searchParams.has('pin')){
  const key=u.searchParams.get('pin')
  for(const x of pool)if(await digest(x)===key){
   const scale=Number(u.searchParams.get('rate')),shift=Number(u.searchParams.get('ms'))
   if(!(scale>=.95&&scale<=1.05&&Math.abs(shift)<=91000))return reply({},400)
   return serve(x.rows,{scale,shift},u.searchParams.get('mode'),m[5])
  }
  return reply({},409)
 }
 const release=extra.get('filename')||''
 const requested=format(release)
 const exactFps=Math.round(1000*Number((release.match(/(23[.,]976|24|25|30)\s*fps/i)?.[1]||'').replace(',','.')))
 const longest=Math.max(...pool.map(x=>x.rows.length))
 const valid=pool.filter(x=>x.rows.length>=longest*.55)
 // Prefer the cleanest matching translation when mirrors share every start.
 for(const x of valid){
  const damaged=x.rows.filter(r=>/[�]|Ã.|Ä±|ÅŸ/.test(r.body)||r.body.length>160).length
  x.clean=1-Math.min(1,damaged*5/x.rows.length)
 }
 valid.sort((a,b)=>(b.score>=90)-(a.score>=90)||Number(b.fmt===requested&&!!requested)-Number(a.fmt===requested&&!!requested)||b.clean-a.clean||b.priority-a.priority)
 pool=valid
 const direct=english.filter(x=>x.score>=90)
 const refsToCheck=direct.length?direct:english.filter(x=>x.compatible)
 const cache=new Map()
 if(net===fetch){
  for(const x of [...pool,...english])x.pin=await digest(x)
 }
 function compare(x,ref){
  if(!cache.has(x))cache.set(x,new Map())
  const m=cache.get(x)
  if(!m.has(ref)){
   const key=x.pin+'-'+ref.pin
   const saved=net===fetch&&verified.get(key)
   if(saved&&saved.until>Date.now())m.set(ref,saved.value)
   else{
    const value=fit(x.rows,ref.rows)||stepFit(x.rows,ref.rows)
    m.set(ref,value)
    if(net===fetch&&value){
     if(verified.size>=160)verified.delete(verified.keys().next().value)
     verified.set(key,{value,until:Date.now()+14400000})
    }
   }
  }
  return m.get(ref)
 }
 for(const x of pool)x.pin??=await digest(x)
 const gradingRef=refsToCheck[0]||(requested&&english.find(x=>x.fmt===requested))
 const target=exactFps||direct[0]?.fps||pool[0].fps
 for(const x of pool){
  const f=gradingRef?compare(x,gradingRef):null
  x.copies=valid.filter(y=>x!==y&&overlap(x.rows,y.rows)>.985).length
  const support=pool.some(y=>x!==y&&x.pin!==y.pin&&overlap(x.rows,y.rows)>=.55)
  const releaseScore=x.score>=90?25:Math.min(24,(requested&&x.fmt===requested?19:x.fmt&&requested?0:8)+x.score/10)
  const precision=f?Math.min(1,f.score):support?.4:0
  const consistency=f?(f.weak??.66):support?.4:0
  const fpsMatch=target&&x.fps?(target===x.fps?15:0):7
  const dist=f?Math.min(6,Math.abs(f.shift)/750+(f.scale===1?0:1)):0
  const raw=releaseScore+25*precision+fpsMatch+15*consistency+10*x.rows.length/longest+10*x.clean-dist
  x.grade=x.score>=90?95+Math.min(5,raw/25+(x.score===100?1:0)):Math.max(0,Math.min(94,raw))
 }
 pool.sort((a,b)=>b.grade-a.grade||b.priority-a.priority||b.copies-a.copies||a.pin.localeCompare(b.pin))
 const item=pool[0]
 let fix,mode=item.score>=90?'matched':item.copies?'consensus':'unverified'
 const evidence=refsToCheck.map(ref=>({ref,f:compare(item,ref)})).filter(e=>e.f)
 if(item.score<90){
  const result=direct.length===1?evidence[0]?.f:consensusFit(evidence,item.rows.at(-1).a)
  if(result&&(!result.at||result.at===result.lastPossible||direct.length!==1)){
   const move=result.at||result.scale!==1||Math.abs(result.shift)>180
   fix=move?result:undefined
   mode=result.at?'step'+result.at+'d'+(result.delta+15000):move?'adjusted':'aligned'
  }else if(direct.length>1){
   fix=undefined;mode='unverified'
  }
 }

 if(m[1]==='track')return serve(item.rows,fix,mode,m[5])
 async function entry(item,tag,adjustment,kind){
 const ext='vtt'
 const pin=item.pin||await digest(item)
 if(net===fetch){
  if(recent.size>=6)recent.delete(recent.keys().next().value)
  recent.set(pin,{rows:item.rows,until:Date.now()+14400000})
 }

  const url=new URL(u)

  url.pathname=url.pathname.replace('/subtitles/','/track/').replace(/\.json$/,'.'+ext)
  url.searchParams.set('pin',pin)
  url.searchParams.set('ms',String(adjustment?.shift||0))
  url.searchParams.set('rate',String(adjustment?.scale||1))
  url.searchParams.set('mode',kind)
  url.pathname='/source/'+await digest({rows:item.url})+'/fixed/'+pin+'/'+url.searchParams.get('ms')+'/'+url.searchParams.get('rate')+'/'+(kind==='raw'?'original':'read'+kind)+url.pathname
  for(const k of ['pin','ms','rate','mode'])url.searchParams.delete(k)
  const label='Türkçe · SubSync TR · '+tag
  return {id:'subsynctr12-'+(tag==='Ana'?'1':'2')+'-'+id+'-'+pin+'-'+kind+'-'+(adjustment?.shift||0)+'-'+(adjustment?.scale||1),lang:'tur',label,url:url.href}
 }
 const main=await entry(item,'Ana',fix,mode)
 const timeline=fix?item.rows.map(r=>({a:Math.round(r.a*fix.scale+fix.shift+(r.a>=fix.at?fix.delta:0))})):item.rows
 const different=rows=>rows.length<30||timeline.length<30
   ?rows.length!==timeline.length||rows.some((r,i)=>Math.abs(r.a-timeline[i].a)>260)
   :overlap(rows,timeline)<.985
 const candidates=pool.filter(x=>x.pin!==item.pin)
 const other=candidates.find(x=>different(x.rows))
 let alt
 if(other){
  alt=await entry(other,'Alternatif',undefined,'original')

 }else if(fix){
  alt=await entry(item,'Alternatif',undefined,'original')

 }else{
  const f=evidence.length===1?evidence[0].f:null
  const translation=candidates.find(x=>x.rows.some((r,i)=>r.body!==item.rows[i]?.body))
  if(item.score<90&&f&&f.score>=.7&&(f.weak??.66)>=.5&&(!f.at||f.at===f.lastPossible)&&(f.at||f.scale!==1||Math.abs(f.shift)>180)){
   alt=await entry(item,'Alternatif',f,f.at?'step'+f.at+'d'+(f.delta+15000):'adjusted')

  }else if(translation){
   alt=await entry(translation,'Alternatif',undefined,'original')

  }else{
   alt=await entry(item,'Alternatif',undefined,'raw')

  }
 }
 const subtitles=[main,alt]

 return reply({subtitles})
}
function serve(rows,fix,kind,ext){
 const step=/^(?:read)?step(\d{1,8})d(\d{1,5})$/.exec(kind||'')
 if(step){
  const delta=Number(step[2])-15000
  if(Math.abs(delta)>12000)return reply({},400)
  rows=rows.map(r=>r.a<Number(step[1])?r:{...r,a:r.a+delta,b:r.b+delta})
  kind='readadjusted'
 }
 if(kind?.startsWith('read')){
  rows=readable(rows,fix);fix=undefined;kind=kind.slice(4)
 }

 const mode=['matched','aligned','adjusted','consensus','original','unverified'].includes(kind)?kind:'unverified'
 const res=ext==='ass'?new Response(ass(rows,fix),{headers:{...cors,'content-type':'text/x-ssa; charset=utf-8','x-subsync':mode}}):vtt(render(rows,fix),mode)
 res.headers.set('cache-control','private, max-age=14400')
 return res
}
export function consensusFit(evidence,end){
 const compatible=evidence.filter(x=>x.ref.compatible)
 if(compatible.length<2)return null
 const delta=(a,b)=>!!a.at!==!!b.at||(a.at&&Math.max(a.at,b.at)>Math.min(a.lastPossible,b.lastPossible))?Infinity:Math.max(Math.abs(a.shift-b.shift),Math.abs(a.shift-b.shift+(a.scale-b.scale)*end+(a.delta||0)-(b.delta||0)))
 const groups=compatible.map(x=>compatible.filter(y=>delta(x.f,y.f)<=320))
 groups.sort((a,b)=>b.length-a.length)
 const g=groups[0]
 if(g.length<=compatible.length/2||g.length<2)return null
 if(g.some(x=>g.some(y=>delta(x.f,y.f)>320)))return null
 // Duplicate timelines are not independent corroboration.
 if(g.every(x=>overlap(x.ref.rows,g[0].ref.rows)>.985))return null
 const best=g.slice().sort((x,y)=>y.f.score-x.f.score)[0]
 if(compatible.some(x=>x.ref.weight>best.ref.weight&&delta(x.f,best.f)>320))return null
 if(best.f.at){
  const at=Math.max(...g.map(x=>x.f.at))
  if(at!==Math.min(...g.map(x=>x.f.lastPossible)))return null
  return {...best.f,at}
 }
 return best.f
}
export default {fetch:request=>handle(request)}

// Locate a single persistent offset change, not a slow drift or an isolated typo.
export function stepFit(rows,ref){
 const n=rows.length
 if(n<160||ref.length<120||rows[n-1].a-rows[0].a<360000)return null
 const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
 function peak(part){
  const bins=new Map()
  let j=0
  for(const {a} of part){
   while(j<ref.length&&ref[j].a<a-15000)j++
   for(let k=j;k<ref.length&&ref[k].a<=a+15000;k++){
    const d=ref[k].a-a,key=Math.round(d/200)
    if(!bins.has(key))bins.set(key,[])
    bins.get(key).push(d)
   }
  }
  const best=[...bins.values()].sort((x,y)=>y.length-x.length)
  if(!best.length||best[0].length<part.length*.34)return null
  const d=median(best[0])
  if(best.slice(1).some(b=>b.length>best[0].length*.84&&Math.abs(median(b)-d)>500))return null
  return d
 }
 const size=Math.min(100,Math.floor(n*.16))
 const before=peak(rows.slice(0,size)),after=peak(rows.slice(-size))
 if(before===null||after===null||Math.abs(after-before)<650||Math.abs(after-before)>12000)return null
 function residual(offset){
  let j=0
  return rows.map(({a})=>{
   const t=a+offset
   while(j+1<ref.length&&Math.abs(ref[j+1].a-t)<Math.abs(ref[j].a-t))j++
   const d=ref[j]?.a-t
   if(Math.abs(d)<=320){j++;return d}
   return null
  })
 }
 const l=residual(before),r=residual(after)
 let gain=0,maximum=0,split=0
 const strength=d=>d===null?0:1-Math.abs(d)/500
 for(let i=0;i<n;i++){
  gain+=strength(l[i])-strength(r[i])
  if(gain>maximum){maximum=gain;split=i+1}
 }
 if(split<size||split>n-size||maximum<split*.32||maximum-gain<(n-split)*.32)return null
 let right=split
 while(right<n&&r[right]===null&&right-split<3)right++
 if(l[split-1]===null||r[right]==null||rows[right].a-rows[split].a>12000)return null
 const offsets=[]
 for(const side of [l.slice(0,split),r.slice(split)]){
  const good=side.filter(d=>d!==null)
  if(good.length<side.length*.66)return null
  const mid=median(good)
  for(let i=0;i<6;i++){
   const part=side.slice(Math.floor(i*side.length/6),Math.floor((i+1)*side.length/6)).filter(d=>d!==null)
   if(part.length<side.length*.07||Math.abs(median(part)-mid)>145)return null
  }
  offsets.push(mid)
 }
 const shift=before+offsets[0],next=after+offsets[1]
 if(rows[split].a+next<rows[split-1].b+shift)return null
 return {scale:1,shift,at:rows[split].a,lastPossible:rows[right].a,delta:next-shift,score:.7}
}

export function distinct(items){
 const seen=new Set()
 return items.filter(x=>{
  const key=x.rows.map(r=>r.a).join(',')
  if(seen.has(key))return false
  seen.add(key)
  return true
 })
}