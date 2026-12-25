import {parse,fit,render,overlap,ass,readable} from './timing.mjs'
const sources=['opensubtitles-v3.strem.io','tr-altyazi.altyazi.workers.dev']
const manifest={id:'org.subsync.tr.community',version:'1.4.2',name:'SubSync TR',description:'Türkçe altyazı • Sürüm ve zamanlama kontrolü',resources:['subtitles'],types:['movie','series'],catalogs:[],idPrefixes:['tt']}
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
// A provider can attach a completely unrelated release to a valid IMDb ID.
function titleWords(s){
 const name=String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
 const year=/(?:^|[^\d])(?:19|20)\d{2}(?!\d)/.exec(name)
 if(!year||year.index<3)return []
 return name.slice(0,year.index).match(/[a-z0-9]{3,}/g)||[]
}
export function checkTitles(items){
 const keys=items.map(x=>titleWords(x.title))
 const groups=new Map()
 for(const words of keys)if(words.length){
  const k=words.join(' ')
  groups.set(k,(groups.get(k)||0)+1)
 }
 const top=[...groups].sort((a,b)=>b[1]-a[1])[0]
 if(!top||top[1]<3||top[1]<=keys.filter(a=>a.length).length/2)return items
 const words=new Set(top[0].split(' '))
 return items.filter((x,i)=>x.score>=90||!keys[i].length||keys[i].some(k=>words.has(k))||keys[i].length<2)
}
const median=values=>values.slice().sort((a,b)=>a-b)[values.length>>1]
export function screenTracks(items){
 // Ignore short forced captions when estimating the final dialogue time.
 const tracks=distinct(items.filter(x=>x.rows.length>=40))
 if(tracks.length<3)return items
 const end=x=>x.rows.at(-1).a
 const center=median(tracks.map(end))
 const close=x=>Math.abs(end(x)-center)<=Math.max(75000,center*.062)
 if(center<300000||tracks.filter(close).length<=tracks.length/2)return items
 return items.filter(x=>x.score>=90||close(x))
}
async function lookup(type,id,extras,net){
 const root='/subtitles/'+type+'/'+id
 const extra=new URLSearchParams(extras)
 function decode(entries,index){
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
     return [{scope:root,url:s.url,tr:lang.startsWith('t'),videoSize:Number(s.videoSize)||0,score:rank(s,extra),title:s.subtitleFileName||s.filename||s.movieReleaseName,source:index,fps,info,fmt:format(info),forced:/\bforced\b/i.test(info)}]
    }catch{return []}
   })
 }
 const hash=extra.get('videoHash'),size=extra.get('videoSize')
 async function byHash(){
  if(!/^[0-9a-f]{16}$/i.test(hash||''))return []
  const key=root+'/videoHash='+hash+(/^\d{1,15}$/.test(size||'')?'&videoSize='+size:'')+'.json'
  const hit=previous(net,key)
  if(hit)return hit
  try{
   const raw=JSON.parse(new TextDecoder().decode(await bytes('https://'+sources[0]+key,net)))
   const list=Array.isArray(raw.subtitles)?raw.subtitles.slice(0,1500):[]
   if(list.length)remember(net,key,list)
   return list
  }catch{return []}
 }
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
   return decode(entries,index)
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
 const disc=x=>x.fmt==='BluRay'&&cut(x.info)===cut(name)&&!/(?:^|[^a-z])(?:forced|signs[ ._-]*only|foreign[ ._-]*parts)(?:$|[^a-z])/i.test(x.info)
 const weight=x=>x.score*3+(fps&&fps===x.fps?80:0)+(is4k(name)===is4k(x.info)?30:0)
 const collect=xs=>xs.filter(disc).sort((a,b)=>weight(b)-weight(a))
 const extraDisc=[...collect(variants).slice(0,5),...collect(refs).slice(0,4)]
 const catalogue=type==='movie'?checkTitles(unique):unique
 async function hashed(){
  const rows=decode(await byHash(),0)
  return type==='movie'?checkTitles(rows):rows
 }
 return {catalogue,hashed,disc,extraDisc,titles:new Set(type==='movie'?checkTitles(unique):unique),tur:variants,refs:selected,reserve:refs.filter(x=>!selected.includes(x)).slice(0,3),all:unique.filter(x=>x.tr&&!x.forced)}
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

 const {tur,refs,all,reserve,disc,extraDisc,titles,hashed,catalogue}=await lookup(m[2],id,m[4]||u.search,net)

 if(lock&&hint){
  const key=hint[1]
  let found=false
  for(const x of all)if(await digest({rows:x.url})===key){tur.splice(0,tur.length,x);found=true;break}
  if(!found)for(const x of await hashed())if(x.tr&&!x.forced&&await digest({rows:x.url})===key){tur.splice(0,tur.length,x);break}
 }

 if(!tur.length)return m[1]==='subtitles'?reply({subtitles:[]}):reply({},404)
 const discList=m[1]==='subtitles'?hashed():Promise.resolve([])
 const picks=tur.slice(0,3)
 for(const test of [x=>x.fmt&&x.fmt!==tur[0].fmt,x=>x.source!==tur[0].source,x=>x.fps&&x.fps!==tur[0].fps&&x.fmt!=='CAM',()=>true,()=>true,()=>true]){
  if(picks.length>=10)break
  const next=tur.find(x=>!picks.includes(x)&&test(x))
  if(next)picks.push(next)
 }
 const read=async x=>({...x,okTitle:titles.has(x),rows:await track(x,net)})
 const pending=!lock&&m[1]==='subtitles'?Promise.all(extraDisc.filter(x=>!picks.includes(x)&&!refs.includes(x)&&titles.has(x)).slice(0,5).map(read)):Promise.resolve([])
 const results=await Promise.all([...picks,...(lock?[]:refs)].map(read))
 if(!lock&&reserve.length&&!results.some(x=>!x.tr&&x.rows.length>=40)){
  results.push(...await Promise.all(reserve.map(read)))
 }
 if(!lock&&tur.length>picks.length){
  const ts=results.filter(x=>x.tr&&x.rows.length)
  if(ts.length<2||ts.every(x=>overlap(ts[0].rows,x.rows)>=.985)){
   const more=tur.filter(x=>!picks.includes(x)).slice(0,5)
   results.push(...await Promise.all(more.map(read)))
  }
 }
 const usable=results.filter(x=>x.rows.length)
 const checked=screenTracks(usable.filter(x=>x.okTitle))
 const allowed=new Set(checked)
 const extraTracks=(await pending).filter(x=>x.rows.length)
 let pool=usable.filter(x=>x.tr)

 if(!pool.length)return m[1]==='subtitles'?reply({subtitles:[]}):reply({},502)
 const english=distinct(checked.filter(x=>!x.tr))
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
 // Keep the existing primary ranking, excluding invalid releases.
 const safePool=pool.filter(x=>allowed.has(x))
 if(!safePool.length)return m[1]==='subtitles'?reply({subtitles:[]}):reply({},404)
 const floor=Math.max(...safePool.map(x=>x.rows.length))*.55
 const legacy=safePool.filter(x=>x.rows.length>=longest*.55)
 const valid=legacy.length?legacy:safePool.filter(x=>x.rows.length>=floor)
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
 const auditCache=new Map()
 function passes(ref,f){
  if(!auditCache.has(ref))auditCache.set(ref,new Map())
  const tests=auditCache.get(ref)
  if(!tests.has(f))tests.set(f,verifyFix(item.rows,ref.rows,f))
  return tests.get(f)
 }
 const evidence=refsToCheck.map(ref=>({ref,f:compare(item,ref)})).filter(e=>e.f)
 if(item.score<90){
  const result=direct.length===1?evidence[0]?.f:consensusFit(evidence,item.rows.at(-1).a,passes)
  if(result&&(direct.length!==1||!needsMove(result)||passes(direct[0],result))&&(!result.at||result.at===result.lastPossible||direct.length!==1)){
   const move=needsMove(result)
   fix=move?result:undefined
   mode=result.at?'step'+result.at+'d'+(result.delta+15000):move?'adjusted':'aligned'
  }else if(direct.length>1){
   fix=undefined;mode='unverified'
  }
 }

 if(m[1]==='track')return serve(item.rows,fix,mode,m[5])
 let altRows=[],altSource
 async function entry(item,tag,adjustment,kind){
 if(tag==='Alternatif')altSource=item
 if(tag==='Alternatif')altRows=adjustment?item.rows.map(r=>({a:Math.round(r.a*adjustment.scale+adjustment.shift+(r.a>=adjustment.at?adjustment.delta:0))})):item.rows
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
  return {id:'subsynctr12-'+(tag==='Ana'?'1':tag==='BluRay'?'3':'2')+'-'+id+'-'+pin+'-'+kind+'-'+(adjustment?.shift||0)+'-'+(adjustment?.scale||1),lang:'tur',label,url:url.href}
 }
 let main=await entry(item,'Ana',fix,mode)
 const timeline=fix?item.rows.map(r=>({a:Math.round(r.a*fix.scale+fix.shift+(r.a>=fix.at?fix.delta:0))})):item.rows
 const different=rows=>rows.length<30||timeline.length<30
   ?rows.length!==timeline.length||rows.some((r,i)=>Math.abs(r.a-timeline[i].a)>260)
   :overlap(rows,timeline)<.985
 // Separate disc editions from the primary ranking. Never retime Ana for this menu.
 const allSafe=screenTracks([...checked,...extraTracks])
 const full=allSafe.filter(x=>x.tr&&x.rows.length>=floor)
 const secondary=full.filter(x=>!pool.includes(x)&&x!==item).sort((a,b)=>b.priority-a.priority)
 for(const x of [...secondary,...extraTracks.filter(x=>!x.tr)])x.pin??=await digest(x)
 const candidates=[...pool,...secondary].filter(x=>x.pin!==item.pin&&allSafe.includes(x))
 const alignToMain=x=>fix?fit(x.rows,timeline):compare(x,item)
 const transforms=new Map()
 function match(x){
  if(!transforms.has(x))transforms.set(x,alignToMain(x))
  return transforms.get(x)
 }
 function separated(f){
  return !!f&&(f.at||Math.abs(f.shift)>300||Math.abs(f.shift+(f.scale-1)*timeline.at(-1).a)>450)
 }
 const discRefs=distinct(allSafe.filter(x=>!x.tr&&disc(x)&&x.rows.length>=40))
 const uhd=s=>/(?:^|[^a-z0-9])(?:uhd|2160p|4k)(?:$|[^a-z0-9])/i.test(s)
 const affinity=x=>x.score*3+(exactFps&&x.fps===exactFps?90:0)+(uhd(x.info)===uhd(release)?35:0)+(x.fps?4:0)
 const preferred=xs=>xs.slice().sort((a,b)=>affinity(b)-affinity(a))
 const choices=preferred(candidates.filter(x=>disc(x)&&different(x.rows)&&(!exactFps||!x.fps||exactFps===x.fps)))
 let edition
 for(const x of choices.slice(0,5)){
  const f=match(x)
  if(!f||!separated(f))continue
  if(f.score<.56||x.rows.length<item.rows.length*.65)continue
  const value=affinity(x)+f.score*25+(separated(f)?20:0)
  if(!edition||value>edition.value)edition={x,value,rows:x.rows,kind:'original'}
 }
 // A verified disc reference can supply timing for an existing translation.
 for(const ref of preferred(discRefs).slice(0,4)){
  if(exactFps&&ref.fps&&ref.fps!==exactFps)continue
  const f=compare(item,ref)
  if(!f||f.score<.70||(f.weak??.65)<.50||f.at&&f.at!==f.lastPossible)continue
  if(!passes(ref,f))continue
  const rows=item.rows.map(r=>({a:Math.round(r.a*f.scale+f.shift+(r.a>=f.at?f.delta:0))}))
  if(!different(rows)||Math.abs(f.shift-(fix?.shift||0))<=300&&f.scale===(fix?.scale||1)&&!f.at&&!fix?.at)continue
  const value=affinity(ref)+f.score*25
  if(!edition||value>edition.value)edition={x:item,value,rows,fix:f,kind:f.at?'step'+f.at+'d'+(f.delta+15000):'adjusted'}
 }
 if(edition&&fix&&overlap(edition.rows,item.rows)>.985)edition=undefined
 const possible=candidates.filter(x=>x!==edition?.x&&different(x.rows)&&(!edition||overlap(x.rows,edition.rows)<.985))
 const other=possible.find(x=>separated(match(x)))||possible.find(x=>match(x)||x.rows.length<40)
 let alt
 if(other){
  alt=await entry(other,'Alternatif',undefined,'original')

 }else if(fix){
  alt=await entry(item,'Alternatif',undefined,'original')

 }else{
  const f=evidence.length===1?evidence[0].f:null
  const translation=candidates.find(x=>x!==edition?.x&&!different(x.rows)&&x.rows.some((r,i)=>r.body!==item.rows[i]?.body))
  if(!edition&&item.score<90&&f&&f.score>=.7&&passes(evidence[0].ref,f)&&(f.weak??.66)>=.5&&(!f.at||f.at===f.lastPossible)&&(f.at||f.scale!==1||Math.abs(f.shift)>180)){
   alt=await entry(item,'Alternatif',f,f.at?'step'+f.at+'d'+(f.delta+15000):'adjusted')

  }else if(translation){
   alt=await entry(translation,'Alternatif',undefined,'original')

  }else{
   alt=await entry(item,'Alternatif',undefined,'raw')

  }
 }

 // Only the third slot may use the expanded search. Never feed these votes back into Ana.
 const size=Number(extra.get('videoSize'))||0
 const validDisc=x=>discValid(x,release,exactFps)
 const scoreDisc=x=>discScore(x,release,exactFps,size)
 const expanded=await discList
 const known=new Map(allSafe.map(x=>[x.url,x]))
 const poolDisc=[...expanded,...catalogue].filter(validDisc).sort((a,b)=>scoreDisc(b)-scoreDisc(a))
 const fetchDisc=[]
 for(const x of poolDisc){
  const current=known.get(x.url)
  if(current){
   if(scoreDisc(x)>scoreDisc(current))known.set(x.url,{...x,rows:current.rows,pin:current.pin})
  }else if(fetchDisc.length<5&&!fetchDisc.some(y=>y.url===x.url))fetchDisc.push(x)
 }
 for(const x of await Promise.all(fetchDisc.map(read)))if(x.rows.length>=40)known.set(x.url,x)
 const group=screenTracks([...known.values()]).filter(x=>validDisc(x)&&x.rows.length>=40)
   .sort((a,b)=>scoreDisc(b)-scoreDisc(a))
 const groups=[]
 function propose(x,rows,source,kind,adjustment,quality){
  if(!different(rows)||overlap(rows,altRows)>.985)return
  const value=scoreDisc(source)+quality+(!discClass(release)&&edition&&overlap(edition.rows,rows)>.985?35:0)
  const duplicate=groups.find(g=>overlap(g.rows,rows)>.96)
  if(duplicate&&duplicate.value>=value)return
  if(duplicate)groups.splice(groups.indexOf(duplicate),1)
  groups.push({x,rows,kind,fix:adjustment,value})
 }
 for(const x of distinct(group.filter(x=>x.tr&&x.rows.length>=floor)).slice(0,7)){
  if(x.url===item.url||!different(x.rows)||x.rows.length<item.rows.length*.65)continue
  x.pin??=await digest(x)
  const f=match(x)
  if(f&&separated(f)&&f.score>=.56)propose(x,x.rows,x,'original',undefined,20+25*f.score)
  else if(!f&&x.score>=90&&discSegments(item.rows,x.rows))propose(x,x.rows,x,'original',undefined,30)
 }
 let attempts=0
 for(const ref of distinct(group.filter(x=>!x.tr)).slice(0,6)){
  ref.pin??=await digest(ref)
  const f=compare(item,ref)
  if(f&&f.score>=.70&&(f.weak??.65)>=.50&&(!f.at||f.at===f.lastPossible)&&passes(ref,f)){
   if(Math.abs(f.shift-(fix?.shift||0))<=300&&f.scale===(fix?.scale||1)&&!f.at&&!fix?.at)continue
   const rows=item.rows.map(r=>({a:Math.round(r.a*f.scale+f.shift+(r.a>=f.at?f.delta:0))}))
   propose(item,rows,ref,f.at?'step'+f.at+'d'+(f.delta+15000):'adjusted',f,25*f.score)
  }else if(!f&&attempts++<3){
   const segments=discSegments(item.rows,ref.rows)
   if(segments)propose(item,segments.rows,ref,segments.kind,undefined,15)
  }
 }
 edition=groups.sort((a,b)=>b.value-a.value)[0]
 // A duplicated slot or an offset-only mirror is a poor fallback if the whole-film fit failed.
 const repeat=overlap(altRows,item.rows)>.985
 const offsetOnly=x=>x&&shiftedCopy(item.rows,x)&&Math.abs(item.rows[0].a-x[0].a)>1500
 if(m[2]==='movie'&&!fix&&item.rows.length>=300&&!evidence.some(e=>e.f.score>=.65)
  &&(repeat||offsetOnly(altRows)||offsetOnly(edition?.rows))){
  const family=s=>discCut(s).replace(/(?:^|[+])remastered$/,'')
  const eligible=x=>!x.forced&&x.fmt!=='CAM'&&family(x.info)===family(release)
   &&!/(?:in[ ._-]?colou?r|colou?ri[sz]ed|commentary|work[ ._-]?print|signs[ ._-]*only|anniversary[ ._-]*edition)/i.test(x.info)
  const missing=catalogue.filter(x=>eligible(x)&&!known.has(x.url))
  const additions=[...missing.filter(x=>x.tr).slice(0,3),...missing.filter(x=>!x.tr&&x.fmt==='BluRay').slice(0,4)]
  for(const x of await Promise.all(additions.map(read)))if(x.rows.length>=300)known.set(x.url,x)
  const options=screenTracks([...known.values()].filter(eligible))
  const refs=distinct(options.filter(x=>!x.tr&&x.rows.length>=300)).slice(0,10)
  const matches=[]
  for(const x of options.filter(x=>x.tr&&x.rows.length===item.rows.length).slice(0,10)){
   const diffs=x.rows.map((r,i)=>r.a-item.rows[i].a)
   const center=median(diffs)
   if(Math.abs(center)>90000||diffs.filter(d=>Math.abs(d-center)<1800).length<diffs.length*.72)continue
   let best
   for(const ref of refs){
    if(Math.abs(ref.rows.at(-1).a-x.rows.at(-1).a)>90000)continue
    const result=regional(x.rows,ref.rows)
    if(!result||result.kind==='original')continue
    if(!best||result.hits>best.hits)best={...result,x,center}
   }
   if(best)matches.push(best)
  }
  const current=matches.find(y=>y.x.url===item.url)
  const distinctFrom=(x,y)=>Math.abs(x.center-y.center)>2500
  if(current&&matches.some(x=>distinctFrom(x,current))){
   main=await entry(item,'Ana',undefined,current.kind)
   const replacement=matches.find(y=>y.x.url===altSource?.url)
   if(replacement&&!repeat&&distinctFrom(current,replacement))alt=await entry(replacement.x,'Alternatif',undefined,replacement.kind)
   const discMatch=matches.find(y=>y.x.url===edition?.x.url)
   if(discMatch&&!edition.fix&&distinctFrom(current,discMatch))edition={...edition,kind:discMatch.kind,rows:discMatch.rows}
   const used=[current]
   if(!repeat)used.push(replacement||{center:median(altRows.map((r,i)=>r.a-(item.rows[i]?.a??r.a)))})
   if(edition)used.push(discMatch||{center:median(edition.rows.map((r,i)=>r.a-(item.rows[i]?.a??r.a)))})
   const spare=matches.filter(x=>used.every(y=>distinctFrom(x,y))).sort((a,b)=>b.hits-a.hits)
   if(repeat&&spare.length){
    const x=spare.shift()
    alt=await entry(x.x,'Alternatif',undefined,x.kind)
   }
   if(!edition){
    const x=spare.find(y=>y.x.fmt==='BluRay'&&(!exactFps||!y.x.fps||y.x.fps===exactFps))
    if(x)edition={x:x.x,kind:x.kind,rows:x.rows}
   }
  }
 }
 const subtitles=[main,alt]
 if(edition){
  const third=await entry(edition.x,'BluRay',edition.fix,edition.kind)
  if(third.url!==main.url&&third.url!==alt.url)subtitles.push(third)
 }

 return reply({subtitles})
}
function serve(rows,fix,kind,ext){
 if(/^(?:read)?zones/.test(kind||'')){
  rows=applyZones(rows,kind)
  if(!rows)return reply({},400)
  kind='readadjusted'
 }
 if(/^(?:read)?cuts/.test(kind||'')){
  rows=applyCuts(rows,kind)
  if(!rows)return reply({},400)
  kind='readadjusted'
 }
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
const needsMove=f=>f.at||f.scale!==1||Math.abs(f.shift)>180
export function consensusFit(evidence,end,passes=()=>true){
 const compatible=evidence.filter(x=>x.ref.compatible)
 if(compatible.length<2)return null
 const delta=(a,b)=>!!a.at!==!!b.at||(a.at&&Math.max(a.at,b.at)>Math.min(a.lastPossible,b.lastPossible))?Infinity:Math.max(Math.abs(a.shift-b.shift),Math.abs(a.shift-b.shift+(a.scale-b.scale)*end+(a.delta||0)-(b.delta||0)))
 // A mirror cannot create a majority. Conflicting timestamps on copies are ambiguous.
 const unique=[]
 for(const x of compatible.slice().sort((a,b)=>b.ref.weight-a.ref.weight)){
  const prev=unique.find(y=>shiftedCopy(x.ref.rows,y.ref.rows))
  if(!prev)unique.push(x)
  else if(delta(prev.f,x.f)>320)return null
 }
 const groups=unique.map(x=>unique.filter(y=>delta(x.f,y.f)<=320))
 groups.sort((a,b)=>b.length-a.length)
 const g=groups[0]
 if(g.length<=unique.length/2||g.length<2)return null
 if(g.some(x=>g.some(y=>delta(x.f,y.f)>320)))return null
 // Duplicate timelines are not independent corroboration.
 if(g.every(x=>overlap(x.ref.rows,g[0].ref.rows)>.985))return null
 const best=g.slice().sort((x,y)=>y.f.score-x.f.score)[0]
 if(compatible.some(x=>x.ref.weight>best.ref.weight&&delta(x.f,best.f)>320))return null
 const audit=f=>!needsMove(f)||g.filter(x=>passes(x.ref,f)).length>=Math.max(2,Math.floor(unique.length/2)+1)?f:null
 if(best.f.at){
  const at=Math.max(...g.map(x=>x.f.at))
  if(at!==Math.min(...g.map(x=>x.f.lastPossible)))return null
  return audit({...best.f,at})
 }
 return audit(best.f)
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
// Two releases with the same cue spacing are one vote, even after a uniform shift.
export function shiftedCopy(a,b){
 if(a.length!==b.length||a.length<30)return false
 const d=b[0].a-a[0].a
 let misses=0
 for(let i=0;i<a.length;i++){
  if(Math.abs(b[i].a-a[i].a-d)>12&&++misses>a.length*.015)return false
 }
 return true
}

// Match in chronological order, consuming each anchor once.
function measure(check,reference,transform,start,span){
 const groups=Array.from({length:3},()=>({hits:0,n:0,total:0}))
 let j=0,total=0,hits=0
 for(const row of check){
  const group=groups[Math.min(2,Math.floor(3*(row.a-start)/span))]
  group.n++
  const t=row.a*transform.scale+transform.shift
  while(j<reference.length&&reference[j].a<t-450)j++
  while(j+1<reference.length&&Math.abs(reference[j+1].a-t)<Math.abs(reference[j].a-t))j++
  if(j<reference.length&&Math.abs(reference[j].a-t)<=450){
   const credit=1-Math.abs(reference[j++].a-t)/600
   hits++;group.hits++;group.total+=credit;total+=credit
  }
 }
 return {groups,hits,score:total/check.length}
}
function verifySection(rows,reference,proposal){
 if(rows.length<80)return false
 const start=rows[0].a,span=rows.at(-1).a-start
 if(span<90000)return false
 const train=[],check=[]
 // Alternate time windows inside each third. Short episodes use shorter windows.
 const windows=6*Math.max(2,Math.round(span/1800000))
 for(const row of rows){
  const k=Math.min(windows-1,Math.floor(windows*(row.a-start)/span))
  ;(k%2?check:train).push(row)
 }
 if(train.length<40||check.length<30||check.length<rows.length*.25)return false
 const learned=fit(train,reference)
 if(!learned)return false
 for(const t of [start,start+span]){
  if(Math.abs((learned.scale-proposal.scale)*t+learned.shift-proposal.shift)>160)return false
 }
 const old=measure(check,reference,{scale:1,shift:0},start,span)
 const held=measure(check,reference,learned,start,span)
 const next=measure(check,reference,proposal,start,span)
 for(const result of [held,next]){
  if(result.hits<check.length*.56||result.score<.42)return false
  if(result.groups.some((g,i)=>g.n<4||g.hits<g.n*.4||g.total<old.groups[i].total-.08*g.n))return false
 }
 return {gain:next.score-old.score,validationGain:held.score-old.score,n:check.length}
}
export function verifyFix(rows,reference,f){
 if(!f)return false
 if(!f.at){
  const result=verifySection(rows,reference,f)
  return !!result&&result.gain>=.055&&result.validationGain>=.035
 }
 const split=rows.findIndex(r=>r.a>=f.at)
 if(split<80||split>rows.length-80||rows[split].a+f.delta<=rows[split-1].b)return false
 const before=verifySection(rows.slice(0,split),reference,f)
 const after=verifySection(rows.slice(split),reference,{scale:f.scale,shift:f.shift+f.delta})
 return !!before&&!!after&&[before,after].every(x=>x.gain>=-.03&&x.validationGain>=-.04)
  &&[before,after].some(x=>x.gain>=.055&&x.validationGain>=.035)
}

// Disc-only recovery for several persistent offsets at one playback speed.
// Discover plateaus from local peaks, then require unambiguous adjacent cues.
export function discSegments(rows,ref){
 if(rows.length<300||ref.length<240)return null
 const anchors=rows.map(r=>r.a),points=ref.map(r=>r.a)
 const offsets=[]
 let j=0
 for(const t of anchors){
  while(j<points.length&&points[j]<t-12000)j++
  const near=[]
  for(let k=j;k<points.length&&points[k]<=t+12000&&near.length<24;k++)near.push(points[k]-t)
  offsets.push(near)
 }
 const runs=[]
 for(let i=0;i+36<=rows.length;i+=18){
  const bins=new Map()
  for(let k=i;k<i+36;k++)for(const d of offsets[k]){
   const key=Math.round(d/200)
   if(!bins.has(key))bins.set(key,[])
   bins.get(key).push(d)
  }
  const best=[...bins.values()].sort((a,b)=>b.length-a.length)[0]
  if(!best||best.length<23)continue
  const d=median(best),last=runs.at(-1)
  if(last&&Math.abs(last.d-d)<180){last.end=i+18;last.count++}
  else runs.push({d,start:i+18,end:i+18,count:1})
 }
 const stable=runs.filter(x=>x.count>=3)
 if(stable.length<2||stable.length>6)return null
 const parts=[{i:0,d:stable[0].d}]
 const good=(i,d)=>offsets[i].some(x=>Math.abs(x-d)<230)
 for(let k=1;k<stable.length;k++){
  const a=stable[k-1],b=stable[k]
  if(Math.abs(b.d-a.d)<650)return null
  const splits=[]
  for(let i=a.end+1;i<=b.start;i++){
   if(!good(i-1,a.d)||!good(i,b.d)||good(i-1,b.d)||good(i,a.d))continue
   let supported=0
   for(let n=0;n<8;n++)supported+=Number(good(i-1-n,a.d))+Number(good(i+n,b.d))
   if(supported>=14)splits.push(i)
  }
  if(splits.length!==1)return null
  parts.push({i:splits[0],d:b.d})
 }
 for(const [k,p] of parts.entries()){
  const section=rows.slice(p.i,parts[k+1]?.i)
  if(p.i&&rows[p.i].a+p.d<=rows[p.i-1].b+parts[k-1].d)return null
  const v=verifySection(section,ref,{shift:p.d,scale:1})
  if(!v||v.gain<-.025||v.validationGain<-.025||
     Math.abs(p.d)>180&&(v.gain<.08||v.validationGain<.05))return null
 }
 if(!parts.some(p=>Math.abs(p.d)>300))return null
 const kind='cuts'+parts.map(p=>p.i+'d'+(p.d+12000)).join('s')
 const adjusted=applyCuts(rows,kind)
 return adjusted?{kind,rows:adjusted}:null
}
function applyCuts(rows,kind){
 const match=/^(?:read)?cuts(0d\d{1,5}(?:s\d{1,4}d\d{1,5}){1,5})$/.exec(kind)
 if(!match)return null
 const parts=match[1].split('s').map(s=>s.split('d').map(Number))
 for(const [k,[i,d]] of parts.entries()){
  if(i>=rows.length||d>24000||k&&(i<=parts[k-1][0]||rows[i].a+d<=rows[i-1].b+parts[k-1][1]))return null
 }
 let k=0
 if(rows[0].a+parts[0][1]<12000)return null
 return rows.map((r,i)=>{
  if(parts[k+1]?.[0]===i)k++
  const d=parts[k][1]-12000
  return {...r,a:r.a+d,b:r.b+d}
 })
}
export function discCut(s){
 const v=String(s).toLowerCase().replace(/[^a-z0-9]/g,'')
 return ['directorscut','directorcut','extended','unrated','theatrical','finalcut','redux','specialedition','ultimatecut','alternatecut','internationalcut','uncut','remastered'].filter(k=>v.includes(k)).map(k=>k==='directorcut'?'directorscut':k).join('+')
}
function discClass(s){
 return /(?:^|[^a-z0-9])(?:uhd|2160p|4k|bd[ ._-]?(?:66|100))(?![a-z0-9])/i.test(s)?2:/1080[pi]|720p|bd[ ._-]?(?:25|50)/i.test(s)?1:0
}
function discValid(x,release,fps){
 return (x.fmt==='BluRay'||/bd[ ._-]?(?:mv|iso)|blu[ ._-]?ray/i.test(x.info)&&x.fmt!=='WEB')
 &&!x.forced&&!/forced|signs[ ._-]*only|foreign[ ._-]*parts|commentary/i.test(x.info)
 &&discCut(x.info)===discCut(release)&&(!fps||!x.fps||x.fps===fps)
}
function discScore(x,release,fps,size){
 const cls=discClass(release),other=discClass(x.info)
 const resolution=cls&&other?(cls===other?65:-65):(!cls&&other===2?-35:0)
 const bytes=size>0&&x.videoSize>0?(size===x.videoSize?150:-45):0
 return x.score*3+resolution+bytes+(fps&&fps===x.fps?90:0)+(/remux/i.test(release)&&/remux/i.test(x.info)?20:0)
}

// Refine only portions with a sharp local peak and independent support.
// Offsets use original cue indexes so seeking and cache misses are deterministic.
export function regional(rows,ref){
 if(rows.length<300||ref.length<rows.length*.55||ref.length>rows.length*1.6)return null
 let j=0
 const near=rows.map(({a})=>{
  while(j<ref.length&&ref[j].a<a-2000)j++
  const out=[]
  for(let k=j;k<ref.length&&k<j+8&&ref[k].a<=a+2000;k++)out.push([ref[k].a-a,k])
  return out
 })
 function evaluate(start,end,parity,d){
  let last=-1,hits=0,score=0,n=0
  for(let i=start+parity;i<end;i+=2){
   let err=451,key=-1
   n++
   for(const [offset,k] of near[i]){
    const e=Math.abs(offset-d)
    if(k>last&&e<err){err=e;key=k}
   }
   if(key>=0){hits++;score+=1-err/650;last=key}
  }
  return {hits,score,n}
 }
 const count=Math.min(48,Math.max(4,Math.round(rows.length/64)))
 const shifts=[]
 let hits=0,gain=0,good=0,baseline=0
 for(let k=0;k<count;k++){
  const a=Math.floor(k*rows.length/count),b=Math.floor((k+1)*rows.length/count)
  const trial=[]
  for(let d=-1500;d<=1500;d+=100)trial.push({...evaluate(a,b,0,d),d})
  trial.sort((x,y)=>y.score-x.score||Math.abs(x.d)-Math.abs(y.d))
  const best=trial[0],old=evaluate(a,b,1,0),held=evaluate(a,b,1,best.d)
  const unique=!trial.some(t=>Math.abs(t.d-best.d)>=600&&t.score>=best.score*.87)
  const ok=unique&&best.hits>=best.n*.45&&held.hits>=held.n*.43
  const change=ok&&Math.abs(best.d)>=200&&held.score-old.score>=held.n*.065&&held.hits>=old.hits
  const final=change?held:old
  if(ok||old.hits>=old.n*.5)good++
  shifts.push(change?best.d:0)
  gain+=final.score-old.score
  hits+=final.hits
  baseline+=old.hits
 }
 if(good<count*.65||hits<rows.length*.235)return null
 const spread=Math.max(...shifts)-Math.min(...shifts)
 const adjust=spread>=400&&shifts.filter(Boolean).length>=2&&gain>=rows.length*.018
 const kind=adjust?'zones'+shifts.map(x=>(x/100+15).toString(36)).join(''):'original'
 const adjusted=adjust?applyZones(rows,kind):rows
 if(!adjusted)return null
 if(adjust){
  // Check the delivered, smoothed timeline as a whole. Do not reuse anchors.
  const countHits=track=>{
   let j=0
   const hits=[0,0,0]
   for(let i=0;i<track.length&&j<ref.length;i++){
    const t=track[i].a
    while(j+1<ref.length&&Math.abs(ref[j+1].a-t)<Math.abs(ref[j].a-t))j++
    if(Math.abs(ref[j].a-t)<=450){hits[Math.floor(i*3/track.length)]++;j++}
   }
   return hits
  }
  const before=countHits(rows),after=countHits(adjusted)
  if(after.some((n,i)=>n<before[i]-2)||after.reduce((s,n,i)=>s+n-before[i],0)<rows.length*.035)return null
 }
 return {kind,rows:adjusted,hits,baseline,score:hits/rows.length}
}
function applyZones(rows,kind){
 const m=/^(?:read)?zones([0-9a-u]{4,48})$/.exec(kind)
 if(!m)return null
 const shifts=Array.from(m[1],c=>(parseInt(c,36)-15)*100)
 if(rows.length<300||shifts.length!==Math.min(48,Math.max(4,Math.round(rows.length/64))))return null
 let last=-1
 const out=[]
 for(let i=0;i<rows.length;i++){
  const r=rows[i],k=Math.ceil((i+1)*shifts.length/rows.length)-1
  const a=Math.floor(k*rows.length/shifts.length)
  const d=k&&i-a<5?Math.round(shifts[k-1]+(shifts[k]-shifts[k-1])*(i-a+1)/6):shifts[k]
  if(r.a+d<0||r.a+d<last)return null
  out.push({...r,a:r.a+d,b:r.b+d})
  last=r.a+d
 }
 return out
}
