import {limited,format} from './providers.mjs'
import {family,part} from './edition.mjs'
import {quality} from './quality.mjs'
import {affinityScore} from './analysis.mjs'
import {parse} from './timing.mjs'
import {full,list,proTrack,retryDelay} from './pro.mjs'
import {dialogueEnd} from './evidence.mjs'
const api='https://api.thesubtitledb.org',gd='https://api.gestdown.info'
const caches=new WeakMap()
export const usable=net=>net===fetch||net.pc193===true
async function read(net,url,json=true){
 let c=caches.get(net)
 if(!c){c=new Map();caches.set(net,c)}
 const hit=c.get(url),now=Date.now(),host=new URL(url).origin
 if(hit?.expires>now)return hit.job
 if(c.get(host)>now)return
 const entry={expires:now+10000}
 entry.job=(async()=>{
  const options={redirect:'manual',signal:AbortSignal.timeout(json?2400:3000)}
  let r=await net(new URL(url),options)
  if(!json&&r.status===302&&host===api){
   const dest=new URL(r.headers.get('location'),url)
   await r.body?.cancel()
   if(dest.origin!=='https://files.thesubtitledb.org'||dest.username||dest.password)return
   r=await net(dest,options)
  }
  if(r.status===429)c.set(host,Date.now()+retryDelay(r.headers.get('retry-after')))
  if(!r.ok||!r.body)return
  const raw=await limited(r.body)
  let s=new TextDecoder().decode(raw)
  if(json)return JSON.parse(s)
  if(s.includes('�'))s=new TextDecoder('windows-1254').decode(raw)
  const rows=parse(s)
  return rows.length>=40&&rows.length<=5000?rows:undefined
 })().catch(()=>undefined)
 if(c.size>=60)c.delete(c.keys().next().value)
 c.set(url,entry)
 const v=await entry.job
 entry.expires=Date.now()+(!v?2500:json&&v.subtitles?.total===0?90000:json?21600000:1800000)
 return v
}
export async function catalogue(net,id){
 const [tt,s,e]=id.split(':')
 const path=tt+(s?'/season/'+Number(s)+'/episode/'+Number(e):'')
 const data=await read(net,api+'/v1/by-imdb/'+path+'?lang=tr&limit=100')
 if(data?.title?.imdb&&data.title.imdb!==tt)return []
 return (data?.subtitles?.items||[]).slice(0,100).filter(x=>{
  const ep=x.release_name?.match(/S(\d+)E(\d+)/i)
  return x.language==='tr'&&!x.ai&&!x.ai_transcribed&&['srt','vtt'].includes(x.format)&&
   /^\d{1,12}$/.test(x.id)&&x.cues>=40&&x.cues<=5000&&x.duration_s>0&&x.cues>x.duration_s/75&&
   (!ep||+ep[1]===+s&&+ep[2]===+e)&&!part(x.release_name)&&
   !/forced|foreign.parts|signs.only|commentary|trailer|\bcam\b|hdcam/i.test(x.release_name)
 })
}
export async function gest(net,id){
 const [tt,s,e]=id.split(':')
 if(!s)return
 const tv=(await read(net,'https://v3-cinemeta.strem.io/meta/series/'+tt+'.json'))?.meta?.tvdb_id
 if(!/^\d+$/.test(tv))return
 const show=(await read(net,gd+'/shows/external/tvdb/'+tv))?.shows?.find(x=>+x.tvDbId===+tv)
 if(!/^[a-z0-9]+$/i.test(show?.id||''))return
 const data=await read(net,gd+'/subtitles/get/'+show.id+'/'+Number(s)+'/'+Number(e)+'/English')
 if(+data?.episode?.season!==+s||+data.episode.number!==+e)return
 const x=data.matchingSubtitles?.find(r=>r.completed&&r.language==='English'&&!r.hearingImpaired&&/^[a-z0-9]+$/i.test(r.subtitleId))
 if(!x)return
 const rows=await read(net,gd+'/subtitles/download/'+x.subtitleId,false)
 if(rows)return {rows,lang:'eng',source:3,info:x.version||'',url:gd+'/subtitles/download/'+x.subtitleId,compatible:true,score:0,fmt:'WEB'}
}
export async function replay(net,id,key){
 const sub=key.slice(1)
 if(key[0]==='p')return proTrack(net,id,sub)
 if(!(await catalogue(net,id)).some(x=>String(x.id)===sub))return
 return read(net,api+'/get/'+sub,false)
}
export async function rescue(net,id,name,minutes,deadline,target=family(name)){
 if(!usable(net)||part(name))return
 const series=id.includes(':')
 const pool=(await catalogue(net,id)).filter(x=>family(x.release_name)===target)
 const weight=x=>affinityScore(name,{info:x.release_name},0)*4+Number(format(name)===format(x.release_name))*5+Math.min(10,x.cues/150)
 const seen=new Set()
 const selected=pool.sort((a,b)=>weight(b)-weight(a)).filter(x=>{
  const k=x.cues+'-'+x.duration_s
  if(seen.has(k))return false
  seen.add(k);return true
 }).slice(0,3).map(x=>({key:'t'+x.id,count:x.cues}))
 if(series&&!selected.length&&Date.now()<deadline){
  for(const x of (await list(net,id)).slice(0,3)){
   const m=x.title.match(/S(\d+)E(\d+)/i)
   if(m&&+m[1]===+id.split(':')[1]&&+m[2]===+id.split(':')[2]&&!/forced|signs.only/i.test(x.title))selected.push({key:'p'+x.sub_id})
  }
 }
 for(const x of selected){
  if(Date.now()>=deadline)return
  const rows=await replay(net,id,x.key)
  if(!rows||!full(rows,false)||x.count&&rows.length<x.count*.94){
   if(net===fetch&&globalThis.process?.env?.SUBSYNC_DEBUG==='1')console.log(JSON.stringify({pc193:rows?'INCOMPLETE':'DOWNLOAD_FAILED',source:'tsdb/pro'}))
   continue
  }
  if(!full(rows)||quality(rows)<.45){
   if(net===fetch&&globalThis.process?.env?.SUBSYNC_DEBUG==='1')console.log(JSON.stringify({pc193:'WRONG_LANGUAGE_OR_QUALITY',source:'tsdb/pro'}))
   continue
  }
  const ratio=dialogueEnd(rows)/(60000*minutes)
  if(minutes&&(ratio<.85||ratio>1.025))continue
  return {rows,key:x.key}
 }
 if(series&&pool.length&&Date.now()<deadline){
  const [,s,e]=id.split(':')
  for(const x of (await list(net,id)).slice(0,2)){
   const m=x.title.match(/S(\d+)E(\d+)/i)
   if(!m||+m[1]!==+s||+m[2]!==+e||/forced|signs.only/i.test(x.title))continue
   const rows=await proTrack(net,id,x.sub_id)
   if(full(rows)&&quality(rows)>=.45)return {rows,key:'p'+x.sub_id}
  }
 }
}
