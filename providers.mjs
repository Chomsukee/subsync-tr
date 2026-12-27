import {dialogueEnd} from './evidence.mjs'
import {hashMatch,groupMatch} from './quality.mjs'
import {parse} from './timing.mjs'
import {fpsOf,affinityScore} from './analysis.mjs'
import {cut as discCut,complete,family} from './edition.mjs'
import {observe,recall} from './memory.mjs'
const sources=['opensubtitles-v3.strem.io','tr-altyazi.altyazi.workers.dev']
export async function theatricalDuration(id,net){
 const key='duration|'+id
 const hit=previous(net,key)
 if(hit)return hit
 try{
  const u=new URL('https://v3-cinemeta.strem.io/meta/movie/'+id+'.json')
  const r=await net(u,{redirect:'error',signal:AbortSignal.timeout(1100)})
  if(!r.ok||!r.body)return 0
  const data=JSON.parse(new TextDecoder().decode(await limited(r.body)))
  const minutes=Number(/^(\d{2,3})\s*min$/i.exec(data.meta?.runtime)?.[1])
  if(minutes>=45&&minutes<=400){remember(net,key,minutes);return minutes}
 }catch{}
 return 0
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
const safe=u=>u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
 (sources.includes(u.hostname)||/(^|\.)(strem\.io|stremio\.com|opensubtitles\.(org|com))$/.test(u.hostname))
const inflight=new WeakMap()
function bytes(url,net){
 let jobs=inflight.get(net)
 if(!jobs){jobs=new Map();inflight.set(net,jobs)}
 const key=String(url)
 if(!jobs.has(key))jobs.set(key,download(url,net).finally(()=>jobs.delete(key)))
 return jobs.get(key)
}
async function download(url,net){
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
  if(!r.ok||!r.body)throw Error(r.status===429?'RATE_LIMIT':'DOWNLOAD_FAILED')
  return await limited(r.body)
 }
 throw Error('redirect')
}
export async function limited(stream){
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
 c.set(key,{value,until:Date.now()+(key.startsWith("fresh|")?180000:1800000)})
}
function previous(net,key){
 const c=cacheFor(net),hit=c.get(key)
 if(hit&&hit.until>Date.now())return hit.value
 c.delete(key)
}
export async function track(item,net){
 const key=item.scope+'|'+item.url
 const saved=previous(net,key)
 const matches=rows=>!item.expected||(Array.isArray(item.expected)&&rows.length===item.expected.length&&rows.every((r,i)=>r.a===item.expected[i]))
 if(saved)return matches(saved)?saved:[]
 try{
  let data=await bytes(item.url,net)
  if(data[0]===31&&data[1]===139)data=await limited(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')))
  let text=new TextDecoder().decode(data)
  if(text.includes('\ufffd'))text=new TextDecoder('windows-1254').decode(data)
  const rows=parse(text)
  if(!matches(rows))return []
  if(rows.length>=3&&rows.length<=5000){remember(net,key,rows);return rows}
 }catch{}
 return []
}
const norm=s=>String(s||'').toLowerCase().replace(/\.(mp4|avi|mkv|srt|vtt|webm)$/,'').replace(/[^a-z0-9]+/g,'')
export function rank(sub,extra,hashed=false){
 const name=norm(extra.get('filename'))
 const subtitleName=String(sub.subtitleFileName||'').replace(/(?:[._ -](?:eng|en|tur|tr))?\.(srt|vtt|ass)$/i,'')
 const releases=[sub.filename,sub.fileName,sub.release,sub.label,sub.movieReleaseName,subtitleName].map(norm)
 if(hashMatch(sub,extra,hashed))return 100
 if(name.length>=10&&releases.includes(name))return 90
 const release=norm(sub.movieReleaseName),group=norm(sub.releaseGroup)
 if(group.length>=2&&release.length>=16&&release.endsWith(group)&&name.endsWith(release))return 90
 if(name.length>=14&&group.length>=3&&name.endsWith(group)&&release.length>6)return 45
 if(name.length>=14&&releases.some(r=>r.includes(name)))return 30
 return 0
}
export function format(s){
 if(/blu(?:e)?[ ._-]?ray|bd[ ._-]?(?:remux|rip|25|50|66|100)|br[ ._-]?rip|uhd[ ._-]?remux|(?:^|[^a-z0-9])bd(?:720|1080|2160)p/i.test(s))return 'BluRay'
 if(/web[ ._-]?(dl|rip)|hmax|amzn|netflix|dsnp|atvp|hulu|disney[ ._-]?plus|(?:^|[ ._-])nf(?:[ ._-]|$)/i.test(s))return 'WEB'
 if(/(?:^|[^a-z0-9])remux(?:$|[^a-z0-9])/i.test(s))return 'BluRay'
 if(/hdcam|camrip|telesync|hdts/i.test(s))return 'CAM'
 return ''
}
export function order(list,type,name){
 const explicit=fpsOf(name)
 const videoFormat=format(name)
 const exact=list.find(x=>x.score>=90&&x.fps)
 const votes=new Map()
 for(const x of list)if(x.fps&&!x.forced&&x.fmt!=='CAM')votes.set(x.fps,(votes.get(x.fps)||0)+1)
 const common=[...votes].sort((a,b)=>b[1]-a[1])[0]?.[0]
 const target=explicit||exact?.fps||
   (type==='movie'&&votes.has(23976)&&(common===23976||/upscale|4320p|2160p|bluray/i.test(name)||((votes.get(23976)||0)>=(votes.get(25000)||0)&&common===25000))?23976:common)
 for(const x of list){
  x.priority=(x.score>=90?500:0)+x.score+(x.fps&&target?(x.fps===target?70:-40):0)
    +(groupMatch(name,x)?36:0)+(videoFormat&&x.fmt===videoFormat?24:0)+(x.fmt==='BluRay'&&/upscale|4320p/i.test(name)?10:0)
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
export const median=values=>values.slice().sort((a,b)=>a-b)[values.length>>1]
export function screenTracks(items){
 // Ignore short forced captions when estimating the final dialogue time.
 const tracks=distinct(items.filter(x=>x.rows.length>=40))
 if(tracks.length<3)return items
 const end=x=>dialogueEnd(x.rows)
 const center=median(tracks.map(end))
 const close=x=>Math.abs(end(x)-center)<=Math.max(75000,center*.062)
 if(center<300000||tracks.filter(close).length<=tracks.length/2)return items
 return items.filter(x=>x.score>=90||close(x))
}
export async function lookup(type,id,extras,net){
 const root='/subtitles/'+type+'/'+id
 const extra=new URLSearchParams(extras)
 function decode(entries,index,hashed=false){
  return entries.flatMap(s=>{
    try{
     const lang=String(s.lang).toLowerCase().split(/[-_ ]/)[0]
     const foreign=!['tur','tr','eng','en'].includes(lang)
     if(!safe(new URL(s.url))||foreign&&(type!=='movie'||!['ces','cze','deu','ger','fra','fre','spa','ita','pol','por','pob','nld','dut','hun','swe','fin','dan','ron','hrv','nor','ell','gre','bul','heb','rus','slv','srp','ara','ukr','kor','jpn'].includes(lang)))return []
     const info=[s.subtitleFileName,s.movieReleaseName,s.label,s.releaseFormat,s.filename,s.fileName,s.release,s.releaseGroup].join(' ')
     if(type==='movie'){
     const wanted=family(extra.get('filename')||''),provided=family(info)
     if(wanted&&provided&&wanted!==provided&&hashMatch(s,extra,hashed))return []
    }
    if(type==='series'){
      const [,season,episode]=id.split(':').map(Number)
      if((+s.season>0&&+s.season!==season)||(+s.episode>0&&+s.episode!==episode))return []
      const ep=info.match(/\bS(\d{1,3})E(\d{1,4})\b/i)
      if(ep&&(+ep[1]!==season||+ep[2]!==episode))return []
     }
     const fps=Number(s.fpsMilli)||Math.round(Number(s.fps)*1000)||0
     return [{scope:root,expected:s.starts,lang,foreign,url:s.url,tr:lang==='tur'||lang==='tr',videoSize:Number(s.videoSize)||0,releaseGroup:s.releaseGroup,score:rank(s,extra,hashed),title:s.subtitleFileName||s.filename||s.movieReleaseName,source:index,fps,info,fmt:format(info),forced:/\bforced\b/i.test(info)}]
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
 const health=[]
 let archive
 const pending=Promise.all(sources.map(async(host,index)=>{
  try{
   const path=root+'.json'
   const key='list|'+host+root
   let entries=[],status="error",reason
   const warm=previous(net,'fresh|'+key)
   if(warm){health[index]=observe(net,host,root,'ok');return decode(warm,index)}
   try{
    const json=JSON.parse(new TextDecoder().decode(await bytes('https://'+host+path,net)))
    if(Array.isArray(json.subtitles)){
     entries=json.subtitles.slice(0,1500)
     status=entries.length?'ok':'empty'
    }
   }catch(e){reason=e.name==='TimeoutError'?'TIMEOUT':e.message==='RATE_LIMIT'?'RATE_LIMIT':'DOWNLOAD_FAILED'}
   if(entries.length&&net===fetch)remember(net,'fresh|'+key,entries)
   health[index]={...observe(net,host,root,status),reason}
   const saved=previous(net,key)||[]
   if(!entries.length)entries=saved
   else{
    const fresh=entries
    // An intermittent missing listing may be reused only with its cached payload.
    entries=entries.concat(saved.filter(s=>s?.url&&previous(net,root+'|'+s.url)&&!fresh.some(x=>x?.url===s.url)))
    if(!saved.length||entries.length===fresh.length)remember(net,key,fresh)
   }
   if(!entries.some(x=>['tur','tr'].includes(x.lang))||health[index].degraded){
    archive??=recall(net,root)
    const stale=(await archive).filter(x=>x.source===index&&!entries.some(y=>y.url===x.url))
    entries=entries.concat(stale)
   }
   return decode(entries,index)
  }catch{return []}
 }))
 const lists=await pending
 const multilingual=checkTitles(lists.flat().filter(x=>x.foreign))
 const all=lists.flat().filter(x=>!x.foreign).sort((a,b)=>b.score-a.score)
 const seen=new Set()
 const unique=all.filter(x=>!seen.has(x.url)&&seen.add(x.url))
 const ordered=order(unique,type,extra.get('filename')||'' )
 const name=extra.get('filename')||''
 const fmt=format(name)
 const fps=fpsOf(name)
 const is4k=s=>/\b(uhd|2160p|4k)\b/i.test(s)
 const cut=discCut
 const refs=ordered.filter(x=>!x.tr&&!x.forced&&x.fmt!=='CAM'&&(x.score>=90||cut(x.info)===cut(name)))
 for(const x of refs){
  x.compatible=!!((fmt?x.fmt===fmt:true)&&(!fps||x.fps===fps))
  x.weight=affinityScore(name,x,Number(extra.get('videoSize')))+(x.score>=90?1000:0)+x.score+(x.compatible?100:0)+(is4k(name)&&is4k(x.info)?16:0)+(fps&&x.fps===fps?80:0)+(x.fps?10:0)
 }
 refs.sort((a,b)=>b.weight-a.weight)
 const selected=refs.slice(0,2)
 for(const predicate of [x=>x.fps&&!selected.some(y=>x.fps===y.fps)&&x.compatible,x=>x.fmt&&!selected.some(y=>x.fmt===y.fmt),()=>true,()=>true]){
  if(selected.length>=6)break
  const next=refs.find(x=>!selected.includes(x)&&predicate(x))
  if(next)selected.push(next)
 }
 const variants=ordered.filter(x=>x.tr&&!x.forced&&x.fmt!=='CAM'&&
  (x.score>=90||complete(x,name)&&(!cut(x.info)||cut(x.info)===cut(name))))
 const disc=x=>x.fmt==='BluRay'&&cut(x.info)===cut(name)&&!/(?:^|[^a-z])(?:forced|signs[ ._-]*only|foreign[ ._-]*parts)(?:$|[^a-z])/i.test(x.info)
 const weight=x=>x.score*3+(fps&&fps===x.fps?80:0)+(is4k(name)===is4k(x.info)?30:0)
 const collect=xs=>xs.filter(disc).sort((a,b)=>weight(b)-weight(a))
 const extraDisc=[...collect(variants).slice(0,5),...collect(refs).slice(0,4)]
 const catalogue=type==='movie'?checkTitles(unique):unique
 async function hashed(){
  const rows=decode(await byHash(),0,true).filter(x=>!x.foreign)
  return type==='movie'?checkTitles(rows):rows
 }
 return {health,multilingual,catalogue,hashed,disc,extraDisc,titles:new Set(catalogue),tur:variants,refs:selected,reserve:refs.filter(x=>!selected.includes(x)).slice(0,3),all:unique.filter(x=>x.tr&&!x.forced)}
}
