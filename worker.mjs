import {overlapByRegion,tailOK,timelineChoice,fileKey} from './evidence.mjs'
import {catalogue as loadCatalogue,gest,usable as online,rescue,replay} from './catalogue.mjs'
import {preferred as preferencePin} from './memory.mjs'
import {quality,groupMatch} from './quality.mjs'
import {needsMove,transform,consensusFit,stepFit,shiftedCopy,verifyFix,discSegments,applyCuts,discCut,discClass,discScore,discValid,regional,applyZones} from './matching.mjs'
export {consensusFit,stepFit,shiftedCopy,verifyFix,discSegments,discCut,regional} from './matching.mjs'
import {fit,render,overlap,ass,readable} from './timing.mjs'
import {median,lookup,track,format,screenTracks,distinct,theatricalDuration} from './providers.mjs'
export {rank,order,format,checkTitles,screenTracks,distinct} from './providers.mjs'
import {recoverMovie} from './recovery.mjs'
import {selectPro,proTrack} from './pro.mjs'
import {save,verifiedProfile} from './memory.mjs'
import {fpsOf,affinityScore,independent,supportScore,sceneAudit,scenes} from './analysis.mjs'
import {solve,applyWarp} from './align.mjs'
export function withinRuntime(rows,minutes){
 if(rows.length<40)return false
 const end=minutes*60000
 return rows[Math.floor(rows.length*.98)].a<=end*1.015&&rows.at(-4).a<=end+90000&&rows.at(-1).a>=end*.87
}
const warpCache=new Map()
function recover(item,ref,expired,live){
 const key=item.pin+':'+ref.pin
 const cached=live&&warpCache.get(key)
 if(cached&&cached.until>Date.now()){
  if(cached.noMatch)return null
  const rows=applyWarp(item.rows,cached.kind)
  if(rows)return {...cached,rows}
 }
 const plan=solve(item.rows,ref.rows,{expired,partial:true})
 if(live&&!expired()){
  if(warpCache.size>=64)warpCache.delete(warpCache.keys().next().value)
  if(plan){
   const {kind,scale,segments,uncertain}=plan
   warpCache.set(key,{kind,scale,segments,uncertain,until:Date.now()+3600000})
  }else warpCache.set(key,{noMatch:true,until:Date.now()+300000})
 }
 return plan
}
import {part,complete,family,dualCatalog,pairedCuts,incompatible} from './edition.mjs'
import {localClock,applyClock} from './clock.mjs'
const manifest={id:'org.subsync.tr.community',version:'1.9.3',name:'SubSync TR',description:'Türkçe altyazı • Sürüm ve zamanlama kontrolü',resources:['subtitles'],types:['movie','series'],catalogs:[],idPrefixes:['tt']}
const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, OPTIONS','access-control-allow-headers':'*','cache-control':'no-store'}
const reply=(obj,status=200)=>Response.json(obj,{status,headers:cors})
const vtt=(body,mode)=>new Response(body,{headers:{...cors,'content-type':'text/vtt; charset=utf-8','x-subsync':mode}})
const recent=new Map(), verified=new Map()
export function lateOnly(rows){
 // No change through minute 55. Ramp to -1.5 s at minute 70; keep cue lengths.
 return rows.map(row=>{
  const d=Math.round(1500*Math.min(1,Math.max(0,(row.a-3300000)/900000)))
  return {...row,a:row.a-d,b:row.b-d}
 })
}

export async function handle(req,net=fetch,diagnose){
 const started=Date.now()
 if(req.method==='OPTIONS')return new Response(null,{headers:cors})
 if(req.method!=='GET')return reply({},405)
 const u=new URL(req.url)
 if(u.pathname==='/manifest.json')return reply(manifest)
 const external=u.pathname.match(/^\/extra\/(tt\d{5,12}(?::\d{1,4}:\d{1,5})?)\/([tp]\d{1,12})\/([a-f0-9]{24})\.vtt$/)
 if(external){
  const [,id,key,pin]=external
  const rows=await replay(net,id,key)
  if(!rows||await digest({rows:[id,key,rows]})!==pin)return reply({},409)
  return serve(rows,undefined,'readoriginal','vtt')
 }
 const pinned=u.pathname.match(/^\/pro\/(tt\d{5,12})\/(\d{1,10})\/([a-f0-9]{24})\/(-?\d{1,6})\.vtt$/)
 if(pinned){
  const [,movie,sub,pin,delta]=pinned
  const shift=Number(delta)
  if(Math.abs(shift)>120000)return reply({},400)
  const cached=recent.get('pro'+pin)
  const rows=net===fetch&&cached?.until>Date.now()?cached.rows:await proTrack(net,movie,sub)
  if(!rows.length||await digest({rows:[movie,sub,shift,rows]})!==pin)return reply({},409)
  return serve(rows,{scale:1,shift},'readmatched','vtt')
 }
 const repair=u.pathname.match(/^\/repair\/([a-f0-9]{24})(\/subtitles\/movie\/.+)\.vtt$/)
 if(repair){
  const cached=recent.get(repair[1])
  if(net===fetch&&cached?.until>Date.now())return serve(cached.rows,undefined,'readadjusted','vtt')
  u.pathname=repair[2]+'.json'
 }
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

 const name=extra.get('filename')||''
 const liveList=online(net)&&m[1]==='subtitles'&&!repair&&!part(name)
 const preference=liveList&&name?fileKey(name).then(key=>preferencePin(net,'/subtitles/'+m[2]+'/'+id,key)):undefined
 let prefetch
 if(liveList)prefetch=setTimeout(()=>{loadCatalogue(net,id).catch(()=>{})},600)
 const {health,multilingual,tur,refs,all,reserve,disc,extraDisc,titles,hashed,catalogue}=await lookup(m[2],id,m[4]||u.search,net)

 if(lock&&hint){
  const key=hint[1]
  let found=false
  for(const x of all)if(await digest({rows:x.url})===key){tur.splice(0,tur.length,x);found=true;break}
  if(!found)for(const x of await hashed())if(x.tr&&!x.forced&&await digest({rows:x.url})===key){tur.splice(0,tur.length,x);break}
 }

 clearTimeout(prefetch)
 if(liveList&&!tur.length)loadCatalogue(net,id).catch(()=>{})
 let rejection=tur.length?'DOWNLOAD_FAILED':health.find(x=>x.reason)?.reason||'NO_SOURCE'
 const note=reason=>{if(net===fetch&&liveList&&globalThis.process?.env?.SUBSYNC_DEBUG==='1')console.log(JSON.stringify({pc193:reason,type:m[2],ms:Date.now()-started}))}
 async function fallback(target=family(name)){
  if(!liveList||Date.now()-started>8700)return []
  const result=await rescue(net,id,name,target==='theatrical'?await runtime:0,started+8800,target).catch(()=>null)
  if(!result)return []
  const {rows,key}=result
  const pin=await digest({rows:[id,key,rows]})
  return [{id:'pc193-'+pin,lang:'tur',label:'Türkçe · SubSync TR · Ana',url:new URL('/extra/'+id+'/'+key+'/'+pin+'.vtt',u).href}]
 }
 // Only explicitly theatrical full movies can use Cinemeta's theatrical duration.
 const checkLength=!lock&&m[1]==='subtitles'&&m[2]==='movie'&&family(name)==='theatrical'&&!part(name)
 const runtime=checkLength?theatricalDuration(id,net):0
 const discList=m[1]==='subtitles'?hashed():Promise.resolve([])
 if(m[1]==='subtitles'&&/^[a-f0-9]{16}$/i.test(extra.get('videoHash')||'')){
  for(const x of (await discList).filter(x=>x.score===100).slice(0,6)){
   if(x.score!==100||x.forced||!complete(x,name)||x.fmt==='CAM'||(family(name)&&family(x.info)&&family(name)!==family(x.info))||
     (x.videoSize&&Number(extra.get('videoSize'))&&x.videoSize!==Number(extra.get('videoSize'))))continue
   x.priority=1000;x.compatible=true
   const dest=x.tr?tur:refs
   const index=dest.findIndex(y=>y.url===x.url)
   if(index>=0)dest.splice(index,1)
   dest.unshift(x);titles.add(x)
  }
 }
 const dual=!tur.some(x=>x.score===100)&&!refs.some(x=>x.score===100)&&!lock&&m[1]==='subtitles'&&m[2]==='movie'&&dualCatalog(catalogue,name)&&
   !catalogue.some(x=>x.score>=90)&&(!format(name)||format(name)==='BluRay')
 const proEnabled=!repair&&!lock&&m[1]==='subtitles'&&m[2]==='movie'&&!part(name)
 const proJobs=new Map()
 async function directPro(target){
  if(!proEnabled||Date.now()-started>7400)return []
  if(!proJobs.has(target))proJobs.set(target,(async()=>{
   const duration=target==='theatrical'||target==='extended'?await (runtime||theatricalDuration(id,net)):0
   const candidates=await selectPro(net,id,extra,target,duration,started+8500)
   const menu=[]
   for(const {sub,rows,shift} of candidates){
    const pin=await digest({rows:[id,sub,shift,rows]})
    if(net===fetch){
     if(recent.size>=12)recent.delete(recent.keys().next().value)
     recent.set('pro'+pin,{rows,until:Date.now()+14400000})
    }
    const url=new URL('/pro/'+id+'/'+sub+'/'+pin+'/'+shift+'.vtt',u)
    menu.push({id:'subsynctr19-'+id+'-'+pin,lang:'tur',label:'Türkçe · SubSync TR · '+(menu.length?'Alternatif':'Ana'),url:url.href})
   }
   return menu
  })().catch(()=>[]))
  return proJobs.get(target)
 }
 async function firstValid(a,b){
  const [first,index]=await Promise.race([a.then(v=>[v,0]),b.then(v=>[v,1])])
  if(first.length)return first
  return index?a:b
 }
 async function missing(status=404){
  if(m[1]!=='subtitles')return reply({},status)
  const pendingFallback=fallback()
  if(m[2]==='movie'&&u.href.length<2850){
   const pro=await firstValid(directPro(family(name)),pendingFallback)
   if(pro.length){
    diagnose?.({health,correction:pro[0].url.includes('/extra/')?'tsdb':'pro'})
    return reply({subtitles:pro})
   }
   const result=await recoverMovie({scope:'/subtitles/movie/'+id,name,catalogue,multilingual,net,minutes:await runtime,expired:()=>Date.now()-started>7800}).catch(()=>null)
   if(result){
    const pin=await digest(result)
    if(repair)return pin===repair[1]?serve(result.rows,undefined,'readadjusted','vtt'):reply({},409)
    if(net===fetch){
     if(recent.size>=6)recent.delete(recent.keys().next().value)
     recent.set(pin,{rows:result.rows,until:Date.now()+14400000})
    }
    const url=new URL(u)
    url.pathname='/repair/'+pin+u.pathname.replace(/\.json$/,'.vtt')
    diagnose?.({health,correction:result.method,segments:result.segments,held:result.held})
    return reply({subtitles:[{id:'subsynctr18-'+id+'-'+pin,lang:'tur',label:'Türkçe · SubSync TR · Alternatif',url:url.href}]})
   }
  }
  const retry=await pendingFallback
  if(retry.length){diagnose?.({health,correction:retry[0].url.includes('/p')?'pro-series':'tsdb'});return reply({subtitles:retry})}
  note(rejection)
  diagnose?.({health,correction:'none',reason:rejection})
  return repair?reply({},409):reply({subtitles:[]})
 }
 if(repair||!tur.length)return missing()
 const picks=tur.slice(0,3)
 for(const test of [x=>x.fmt&&x.fmt!==tur[0].fmt,x=>x.source!==tur[0].source,x=>x.fps&&x.fps!==tur[0].fps&&x.fmt!=='CAM',()=>true,()=>true,()=>true]){
  if(picks.length>=10)break
  const next=tur.find(x=>!picks.includes(x)&&test(x))
  if(next)picks.push(next)
 }
 const reads=new Map()
 const read=async x=>{
  if(!reads.has(x.url))reads.set(x.url,track(x,net))
  return {...x,okTitle:titles.has(x),rows:await reads.get(x.url)}
 }
 const remux=/remux/i.test(name)
 const multi=[]
 if(m[1]==='subtitles'&&format(name)==='BluRay'&&!part(name)&&!tur.some(x=>x.score>=90)){
  const options=multilingual.filter(x=>discValid(x,name,fpsOf(name))||
   (dual&&!family(name)&&['theatrical','directorscut'].includes(family(x.info))&&x.fmt==='BluRay'&&!x.forced))
   .filter(x=>complete(x,name)&&(!discClass(name)||!discClass(x.info)||discClass(name)===discClass(x.info)||dual&&!family(name))&&
    (!fpsOf(name)||!x.fps||x.fps===fpsOf(name))&&!/2in1|commentary|signs[ ._-]*only/i.test(x.info))
  const weight=x=>discScore(x,name,fpsOf(name),Number(extra.get('videoSize')))+(/remux/i.test(x.info)?100:0)+(family(x.info)==='theatrical'?30:0)
  for(const x of options.sort((a,b)=>weight(b)-weight(a))){
   if(multi.some(y=>y.url===x.url||y.lang===x.lang&&family(x.info)===family(y.info)))continue
   multi.push(x)
   if(multi.length===4)break
  }
 }
 const clocks=Promise.all(multi.map(read))
 const dualSources=dual?[
  ...catalogue.filter(x=>!x.tr&&!x.forced&&complete(x,name)&&['','theatrical'].includes(family(x.info))).sort((a,b)=>Number(b.fps===(fpsOf(name)||23976))-Number(a.fps===(fpsOf(name)||23976))).slice(0,7),
  ...catalogue.filter(x=>!x.tr&&!x.forced&&family(x.info)==='directorscut'&&x.fmt==='BluRay').slice(0,4),
  ...catalogue.filter(x=>x.tr&&x.source===1&&!x.forced&&complete(x,name)).slice(0,8),
  ...catalogue.filter(x=>x.tr&&family(x.info)==='directorscut'&&x.fmt==='BluRay').slice(0,4)
 ]:[]
 const editions=Promise.all(dualSources.map(read))
 const targetCut=family(name)
 const unknownCut=!lock&&m[1]==='subtitles'&&m[2]==='movie'&&
  ['finalcut','extended','ultimatecut','unrated','redux'].includes(targetCut)&&!part(name)&&
  !catalogue.some(x=>family(x.info)===targetCut||x.score>=90)
 const needsDuration=!lock&&m[1]==='subtitles'&&m[2]==='movie'&&!part(name)&&format(name)==='BluRay'&&
  ['extended','directorscut','ultimatecut','specialedition'].includes(targetCut)&&
  !tur.some(x=>family(x.info)===targetCut||x.score>=90)
 const extensionTime=needsDuration?theatricalDuration(id,net):0
 const conflicts=unknownCut?catalogue.filter(x=>!x.forced&&complete(x,name)&&family(x.info)&&family(x.info)!==targetCut):[]
 const checks=conflicts.length?Promise.all([
  ...conflicts.filter(x=>!x.tr).slice(0,3),...conflicts.filter(x=>x.tr).slice(0,6),
  ...catalogue.filter(x=>!x.tr&&!x.forced&&!family(x.info)&&complete(x,name)).slice(0,5)
 ].map(read)):[]
 const pending=!lock&&m[1]==='subtitles'?Promise.all(extraDisc.filter(x=>!picks.includes(x)&&!refs.includes(x)&&titles.has(x)).slice(0,5).map(read)):Promise.resolve([])
 const results=await Promise.all([...picks,...(lock?[]:refs)].map(read))
 if(!lock&&reserve.length&&!results.some(x=>!x.tr&&x.rows.length>=40)){
  results.push(...await Promise.all(reserve.map(read)))
 }
 if(!lock&&tur.length>picks.length&&Date.now()-started<7000){
  const ts=results.filter(x=>x.tr&&x.rows.length)
  if(ts.length<2||ts.every(x=>overlap(ts[0].rows,x.rows)>=.985)){
   const more=tur.filter(x=>!picks.includes(x)).slice(0,5)
   results.push(...await Promise.all(more.map(read)))
  }
 }
 const minutes=await runtime
 const baseMinutes=await extensionTime
 const evidenceTracks=await checks
 const opposed=evidenceTracks.filter(x=>family(x.info))
 const plain=[...results,...evidenceTracks].filter(x=>!x.tr&&!family(x.info)&&complete(x,name))
 const plausible=x=>x.score>=90||((!x.tr||!needsDuration||family(x.info)===targetCut||
   (baseMinutes&&x.rows.at(-1)?.a>baseMinutes*60000*1.01)||
   (targetCut==='directorscut'&&results.some(r=>!r.tr&&family(r.info)===targetCut&&r.rows.length>=300&&
    Math.abs(r.rows.at(-1).a-(x.rows.at(-1)?.a||0))<75000&&regional(x.rows,r.rows))))&&(!minutes||withinRuntime(x.rows,minutes))&&
  (!opposed.length||!x.tr||!incompatible(x.rows,opposed,plain)))
 if((minutes||opposed.length)&&!results.some(x=>x.tr&&x.rows.length&&plausible(x))&&Date.now()-started<6000){
  results.push(...await Promise.all(tur.filter(x=>!results.some(y=>y.url===x.url)).slice(0,8).map(read)))
 }
 const minSpan=opposed.length&&plain.length?Math.max(0,...plain.filter(x=>x.rows.length>=300).map(x=>x.rows.at(-1).a))*.82:0
 const usable=results.filter(x=>x.rows.length&&plausible(x)&&(!Number.isFinite(minSpan)||!x.tr||x.rows.at(-1).a>=minSpan))
 const editionTracks=(await editions).filter(plausible)
 const pairing=[...new Map([...editionTracks,...usable.filter(x=>x.okTitle)].map(x=>[x.url,x])).values()]

 let pair=dual?pairedCuts(pairing,name):null
 // Recover unlabelled PAL transfers only if the two editions independently separate.
 if(dual&&!pair&&(!fpsOf(name)||fpsOf(name)===23976)&&Date.now()-started<6400){
  const anchor=pairing.find(x=>!x.tr&&family(x.info)==='theatrical'&&x.rows.length>=300&&(!x.fps||x.fps===23976))
  if(anchor){
   // Some full-length uploads retain a CD1 filename. Never join fragments.
   const firstParts=await Promise.all(catalogue.filter(x=>x.tr&&part(x.info)===1&&!x.forced&&!family(x.info)&&!part(name)&&
    !/commentary|trailer|signs[ ._-]*only/i.test(x.info)).slice(0,3).map(read))
   const fullParts=firstParts.filter(x=>x.rows.length>=300&&x.rows[0].a<anchor.rows[0].a+90000&&
    Math.abs(x.rows.at(-1).a*palRate-anchor.rows.at(-1).a)<45000).map(x=>({...x,info:''}))
   const scaled=[...fullParts,...pairing].filter(x=>x.tr&&!x.forced&&!family(x.info)&&x.rows.length>=300&&
    Math.abs(x.rows.at(-1).a*palRate-anchor.rows.at(-1).a)<75000).slice(0,4)
    .map(x=>({...x,original:x,rows:palRows(x.rows),fps:23976}))
   if(scaled.length){
    const subset=pairing.filter(x=>x.tr||family(x.info)||x.fmt==='BluRay')
    const recovered=pairedCuts([...subset,...scaled],name)

    if(recovered?.theatrical.x.original&&!recovered.director.x.original&&
      regional(recovered.theatrical.x.rows,anchor.rows)?.score>=.26)pair=recovered
    if(!pair){
     const confirmed=independent([anchor,...(await clocks).filter(x=>family(x.info)==='theatrical'&&x.rows.length>=300)])
     const theatre=scaled.find(x=>confirmed.filter(r=>regional(x.rows,r.rows)?.score>=.23).length>=2)
     const director=pairing.filter(x=>x.tr&&family(x.info)==='directorscut'&&x.fmt==='BluRay'&&x.rows.length>=300&&x.fps===23976)
     const dcRefs=pairing.filter(x=>!x.tr&&family(x.info)==='directorscut'&&x.rows.length>=300)
     for(const x of director){
      const ref=dcRefs.find(r=>regional(x.rows,r.rows)?.score>=.27)
      if(ref&&theatre&&!regional(x.rows,anchor.rows)&&!regional(theatre.rows,ref.rows)){
       pair={theatrical:{x:theatre,ref:anchor},director:{x,ref}}
       break
      }
     }
    }
   }
  }
 }
 const preferredCut=family(name)==='directorscut'
 const mainCut=pair&&(preferredCut?pair.director:pair.theatrical)
 const otherCut=pair&&(preferredCut?pair.theatrical:pair.director)
 if(mainCut&&!usable.includes(mainCut.x))usable.push(mainCut.x)
 if(results.some(x=>x.tr&&x.rows.length))rejection=usable.some(x=>x.tr)?'DURATION_REJECTED':'EDITION_MISMATCH'
 const checked=screenTracks(usable.filter(x=>x.okTitle&&(x.score>=90||complete(x,name))))
 if(mainCut&&!checked.includes(mainCut.x))checked.push(mainCut.x)
 const allowed=new Set(checked)
 const extraTracks=(await pending).filter(x=>x.rows.length&&plausible(x)&&complete(x,name))
 let pool=usable.filter(x=>x.tr)

 if(!pool.length)return missing(502)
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
 const exactFps=fpsOf(release)
 const longest=Math.max(...pool.map(x=>x.rows.length))
 // Keep the existing primary ranking, excluding invalid releases.
 const safePool=pool.filter(x=>allowed.has(x))
 if(!safePool.length)return missing()
 if(!lock&&targetCut==='finalcut'&&unknownCut&&!safePool.some(x=>x.score>=90))return missing()
 if(!lock&&targetCut==='coda'&&!safePool.some(x=>family(x.info)==='coda'||x.score>=90))return missing()
 const floor=Math.max(...safePool.map(x=>x.rows.length))*.55
 const legacy=safePool.filter(x=>x.rows.length>=longest*.55)
 const valid=legacy.length?legacy:safePool.filter(x=>x.rows.length>=floor)
 // Prefer the cleanest matching translation when mirrors share every start.
 for(const x of valid){
  x.clean=quality(x.rows)
 }
 valid.sort((a,b)=>(b.score>=90)-(a.score>=90)||Number(b.fmt===requested&&!!requested)-Number(a.fmt===requested&&!!requested)||b.clean-a.clean||b.priority-a.priority)
 pool=valid
 if(liveList&&m[2]==='series'&&!english.some(r=>r.compatible)&&Date.now()-started<3800){
  const reference=await Promise.race([gest(net,id).catch(()=>null),new Promise(resolve=>setTimeout(resolve,1300))])
  if(reference)english.push(reference)
 }
 const direct=english.filter(x=>x.score>=90)
 const refsToCheck=direct.length?direct:english.filter(x=>x.compatible)
 const cache=new Map()
 let analysisMs=0,budgetHit=false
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
    if(analysisMs>520){budgetHit=true;return null}
    const at=performance.now()
    const value=fit(x.rows,ref.rows)||stepFit(x.rows,ref.rows)
    analysisMs+=performance.now()-at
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
 const voters=independent(refsToCheck)
 const gradingRef=refsToCheck[0]||(requested&&english.find(x=>x.fmt===requested))
 const majorityFps=voters.find(v=>v.fps&&voters.filter(r=>r.fps===v.fps).length>voters.length/2)?.fps
 const target=exactFps||direct[0]?.fps||(voters.length>=3&&majorityFps)||pool[0].fps
 for(const x of pool){
  const f=gradingRef&&x.score!==100?compare(x,gradingRef):null
  x.copies=valid.filter(y=>x!==y&&overlap(x.rows,y.rows)>.985).length
  const support=pool.some(y=>x!==y&&x.pin!==y.pin&&overlap(x.rows,y.rows)>=.55)
  const releaseScore=x.score>=90?25:Math.min(24,(requested&&x.fmt===requested?19:x.fmt&&requested?0:8)+x.score/10)
  const precision=f?Math.min(1,f.score):support?.4:0
  const consistency=f?(f.weak??.66):support?.4:0
  const fpsMatch=target&&x.fps?(target===x.fps?15:0):7
  const dist=f?Math.min(6,Math.abs(f.shift)/750+(f.scale===1?0:1)):0
  x.agreement=x.score===100?1:supportScore(x.rows,voters)
 const raw=(groupMatch(release,x)?6:0)+releaseScore+25*precision+fpsMatch+15*consistency+10*x.rows.length/longest+10*x.clean-dist
  x.grade=x.score>=90?95+Math.min(5,raw/25+(x.score===100?1:0)):Math.max(0,Math.min(94,raw))
 }
 // Reward strong independent support without overriding an exact release.
 for(const x of pool){
  const affinity=affinityScore(release,x,Number(extra.get('videoSize')))
  if(x.score<90&&voters.length>=2){
   const bonus=Math.max(0,x.agreement-.48)*30+Math.max(0,affinity)*.4
   // If a strict majority agrees on an unshifted release, discount a lone outlier.
   const majority=voters.length>=3&&pool.some(y=>y.agreement>.78&&y.clean>.9)
   x.grade=Math.min(94,x.grade+bonus-(majority&&x.agreement<.25?36:0))
  }
 }
 pool.sort((a,b)=>b.grade-a.grade||b.priority-a.priority||b.copies-a.copies||a.pin.localeCompare(b.pin))
 const choice=await preference
 const confirmedTrack=choice&&pool.find(x=>x.pin===choice)
 const matchedTimeline=!mainCut&&!direct.length&&(requested==='WEB'||/\bWEB\b/i.test(release))&&timelineChoice(pool,refsToCheck,release)
 const item=mainCut?.x||pool.find(x=>x.score===100)||confirmedTrack||pool.find(x=>x.score>=90)||matchedTimeline||
  (targetCut&&pool.find(x=>family(x.info)===targetCut))||pool[0]
 let fix,mode=item.score>=90?'matched':item.copies?'consensus':'unverified'
 const keepOriginal=!!confirmedTrack&&item===confirmedTrack||!!matchedTimeline&&item===matchedTimeline
 if(keepOriginal)mode='aligned'
 const auditCache=new Map()
 function passes(ref,f){
  if(!auditCache.has(ref))auditCache.set(ref,new Map())
  const tests=auditCache.get(ref)
  if(!tests.has(f))tests.set(f,verifyFix(item.rows,ref.rows,f)&&tailOK(item.rows,transform(item.rows,f),ref.rows)&&sceneAudit(item.rows,ref.rows,transform(item.rows,f)))
  return tests.get(f)
 }
 const evidence=(item.score===100?[]:refsToCheck).map(ref=>({ref,f:compare(item,ref)})).filter(e=>e.f)
 if(!keepOriginal&&!mainCut&&item.score<90){
  const result=direct.length===1?evidence[0]?.f:consensusFit(evidence,item.rows.at(-1).a,passes)
  if(result&&(direct.length!==1||!needsMove(result)||passes(direct[0],result))&&(!result.at||result.at===result.lastPossible||direct.length!==1)){
   const move=needsMove(result)
   fix=move?result:undefined
   mode=result.at?'step'+result.at+'d'+(result.delta+15000):move?'adjusted':'aligned'
  }else if(direct.length>1){
   fix=undefined;mode='unverified'
  }
 }
 // Require a precise release or an independent majority for local recovery.
 let local
 if(!keepOriginal&&!mainCut&&!fix&&item.score<90&&item.rows.length>=96&&item.rows.length<10000&&
    (direct.length===1||voters.length>=2)&&!evidence.some(e=>e.f.score>=.86)&&Date.now()-started<7000){
  const proposals=new Map()
  for(const ref of voters){
   if(item.fmt&&ref.fmt&&item.fmt!==ref.fmt||exactFps&&ref.fps&&ref.fps!==exactFps)continue
   const kind=scenes(item.rows,ref.rows)
   if(!kind)continue
   const rows=applyCuts(item.rows,kind)
   if(!rows||!tailOK(item.rows,rows,ref.rows)||!sceneAudit(item.rows,ref.rows,rows))continue
   const votes=(proposals.get(kind)||0)+1
   proposals.set(kind,votes)
   if(votes>voters.length/2&&(votes>=2||direct.length===1)){
    mode=kind;local=rows;break
   }
  }
 }
 let advanced,partialPlan
 // Keep the validated 1.5 choice. Only attempt recovery on unresolved timing.
 const profile=await verifiedProfile(net,item.scope,release,item.pin||await digest(item))
 if(!mainCut&&!fix&&!local&&!profile&&mode!=='aligned'&&item.score<90&&m[1]==='subtitles'&&
    (direct.length===1||voters.length>=2)&&!evidence.some(e=>e.f.score>=.86)&&
    Date.now()-started<6500&&u.href.length<2550){
  const deadline=Math.min(started+6800,Date.now()+320)
  const expired=()=>Date.now()>=deadline
  const plans=[]
  try{
   for(const ref of voters.slice(0,3)){
    if(expired())break
    if(item.fmt&&ref.fmt&&item.fmt!==ref.fmt||exactFps&&ref.fps&&ref.fps!==exactFps)continue
    if(discCut(ref.info)!==discCut(release)&&ref.score<90)continue
    const plan=recover(item,ref,expired,net===fetch)
    if(!plan||!tailOK(item.rows,plan.rows,ref.rows))continue
    const same=plans.filter(p=>p.rows.every((r,i)=>Math.abs(r.a-plan.rows[i].a)<=300))
    if(direct.length===1||same.length+1>voters.length/2){
     if(plan.uncertain)partialPlan=plan
     else{advanced=plan;local=plan.rows;mode=plan.kind}
     break
    }
    plans.push(plan)
   }
  }catch{ /* A resource or analysis failure leaves the 1.5 selection intact. */ }
 }
 if(profile){fix=profile.fix;mode='adjusted';local=undefined}

 if(m[1]==='track')return serve(item.rows,fix,mode,m[5])
 let altRows=[],altSource,primary
 async function entry(item,tag,adjustment,kind){
 if(item.original){kind='pal'+kind;item=item.original}
 if(tag==='Alternatif')altSource=item
 if(tag==='Alternatif')altRows=adjustment?item.rows.map(r=>({a:Math.round(r.a*adjustment.scale+adjustment.shift+(r.a>=adjustment.at?adjustment.delta:0))})):item.rows
 const ext='vtt'
 const pin=item.pin||await digest(item)
 if(tag==='Ana')primary={item,pin,kind}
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
 if(mainCut){
  const adjustment=regional(item.rows,mainCut.ref.rows)
  if(adjustment&&adjustment.kind!=='original'){
   local=adjustment.rows;mode=adjustment.kind
  }else mode='original'
 }
 let main=await entry(item,'Ana',fix,mode)
 const timeline=local?local:fix?item.rows.map(r=>({a:Math.round(r.a*fix.scale+fix.shift+(r.a>=fix.at?fix.delta:0))})):item.rows
 const different=rows=>rows.length<30||timeline.length<30
   ?rows.length!==timeline.length||rows.some((r,i)=>Math.abs(r.a-timeline[i].a)>260)
   :overlap(rows,timeline)<.985
 // Separate disc editions from the primary ranking. Never retime Ana for this menu.
 const allSafe=screenTracks([...checked,...extraTracks])
 const full=allSafe.filter(x=>x.tr&&x.rows.length>=floor)
 const secondary=full.filter(x=>!pool.includes(x)&&x!==item).sort((a,b)=>b.priority-a.priority)
 for(const x of [...secondary,...extraTracks.filter(x=>!x.tr)])x.pin??=await digest(x)
 const candidates=[...pool,...secondary].filter(x=>x.pin!==item.pin&&allSafe.includes(x))
 const alignToMain=x=>local||fix?fit(x.rows,timeline):compare(x,item)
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
 const affinity=x=>x.score*3+(exactFps&&x.fps===exactFps?90:0)+(groupMatch(release,x)?48:0)+(uhd(x.info)===uhd(release)?18:0)+(x.fps?4:0)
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
 possible.sort((a,b)=>((b.score>=90)-(a.score>=90))||
  ((b.agreement||0)>.55)-((a.agreement||0)>.55)||Number(a.source===item.source)-Number(b.source===item.source)|| (b.clean??1)-(a.clean??1))
 const other=possible.find(x=>x.source!==item.source&&separated(match(x))&&match(x).score>=.6)||possible.find(x=>separated(match(x)))||possible.find(x=>match(x)||x.rows.length<40)
 let alt
 if(other){
  alt=await entry(other,'Alternatif',undefined,'original')

 }else if(fix||local){
  alt=await entry(item,'Alternatif',undefined,'original')

 }else{
  const f=evidence.length===1?evidence[0].f:null
  const translation=candidates.slice().sort((a,b)=>Number(a.source===item.source)-Number(b.source===item.source)).find(x=>x!==edition?.x&&!different(x.rows)&&x.rows.some((r,i)=>r.body!==item.rows[i]?.body))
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
 const validDisc=x=>complete(x,release)&&discValid(x,release,exactFps)
 const scoreDisc=x=>discScore(x,release,exactFps,size)
 const expanded=await discList
 const known=new Map(allSafe.map(x=>[x.url,x]))
 const poolDisc=[...expanded,...catalogue].filter(x=>validDisc(x)&&!(x.score===100&&x.videoSize&&size&&x.videoSize!==size)).sort((a,b)=>scoreDisc(b)-scoreDisc(a))
 const fetchDisc=[]
 for(const x of poolDisc){
  const current=known.get(x.url)
  if(current){
   if(scoreDisc(x)>scoreDisc(current))known.set(x.url,{...x,rows:current.rows,pin:current.pin})
  }else if(Date.now()-started<7000&&fetchDisc.length<5&&!fetchDisc.some(y=>y.url===x.url))fetchDisc.push(x)
 }
 for(const x of await Promise.all(fetchDisc.map(read)))if(x.rows.length>=40&&plausible(x))known.set(x.url,x)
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
 const repeat=overlap(altRows,timeline)>.985
 const offsetOnly=x=>x&&shiftedCopy(item.rows,x)&&Math.abs(item.rows[0].a-x[0].a)>1500
 if(!mainCut&&m[2]==='movie'&&item.score!==100&&!fix&&!local&&item.rows.length>=300&&Date.now()-started<7000&&!evidence.some(e=>e.f.score>=.65)
  &&(repeat||offsetOnly(altRows)||offsetOnly(edition?.rows))){
  const family=s=>discCut(s).replace(/(?:^|[+])remastered$/,'')
  const eligible=x=>complete(x,release)&&!x.forced&&x.fmt!=='CAM'&&family(x.info)===family(release)
   &&!/(?:in[ ._-]?colou?r|colou?ri[sz]ed|commentary|work[ ._-]?print|signs[ ._-]*only|anniversary[ ._-]*edition)/i.test(x.info)
  const missing=catalogue.filter(x=>eligible(x)&&!known.has(x.url))
  const additions=[...missing.filter(x=>x.tr).slice(0,3),...missing.filter(x=>!x.tr&&x.fmt==='BluRay').slice(0,4)]
  for(const x of await Promise.all(additions.map(read)))if(x.rows.length>=300&&plausible(x)&&complete(x,name))known.set(x.url,x)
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
 if(otherCut&&targetCut&&altSource&&(!family(altSource.info)||family(altSource.info)!==targetCut)&&altSource!==item){
  alt=await entry(item,'Alternatif',undefined,'original')
 }
 if(otherCut&&!targetCut){
  const second=otherCut.x
  const correction=regional(second.rows,otherCut.ref.rows)
  alt=await entry(second,'Alternatif',undefined,correction?.kind||'original')
  edition=undefined
 }else if(partialPlan&&!fix&&!local&&repeat){
  alt=await entry(item,'Alternatif',undefined,partialPlan.kind)
 }
 let clockPlan
 const timedRefs=independent((await clocks).filter(x=>x.rows.length>=300))
 if(!keepOriginal&&!profile&&item.score<90&&!direct.length&&requested==='BluRay'&&u.href.length<2550){
  const plans=[]
  const choices=mainCut?[item,...(!targetCut?[otherCut.x]:[])]:[item]
  for(const x of choices.filter(x=>!x.original))for(const ref of timedRefs){
   if(Date.now()-started>7300||x.score>=90)continue
   const expected=mainCut?(x===pair.director.x?'directorscut':'theatrical'):targetCut
   if(family(ref.info)&&family(ref.info)!==expected)continue
   if(analysisMs>650){budgetHit=true;break}
   const at=performance.now()
   const plan=localClock(x.rows,ref.rows)
   analysisMs+=performance.now()-at
   if(plan&&tailOK(x.rows,plan.rows,ref.rows))plans.push({...plan,x,ref})
  }
  // Preserve a distinct, explicitly labelled disc timing in slot three.
  const discPreference=p=>Number(/remux/i.test(p.ref.info))*2+Number(discClass(p.ref.info)===discClass(name))
  for(const p of plans.sort((a,b)=>discPreference(b)-discPreference(a)||b.score-a.score)){
   const same=plans.filter(q=>q.x===p.x&&q.shifts.every((d,i)=>Math.abs(d-p.shifts[i])<=300))
   const sameClass=q=>!discClass(name)||discClass(name)===discClass(q.ref.info)
   const specific=p.ref.score>=90||remux&&/remux/i.test(p.ref.info)&&sameClass(p)&&discClass(name)!==0
   const agreed=(!remux||/remux/i.test(p.ref.info))&&sameClass(p)&&new Set(same.filter(sameClass).map(q=>q.ref.lang)).size>=2&&same.length*2>timedRefs.length
   if((specific&&p.score>=.7||agreed)&&(!fix&&!local||mainCut)){
    const corrected=await entry(p.x,'Ana',undefined,p.kind)
    if(p.x!==item){
     alt=await entry(item,'Alternatif',fix,mode)
     edition={x:p.x,rows:p.x.rows,kind:'original'}
    }else if(!otherCut||targetCut){
     alt=await entry(item,'Alternatif',fix,mode)
     if(edition&&overlap(edition.rows,p.rows)>.96)edition=undefined
    }
    main=corrected;clockPlan=p;break
   }
   if(!edition&&(!remux||!sameClass(p))&&p.score>=.68&&(!targetCut||p.x===item)&&overlap(p.rows,timeline)<.96&&overlap(p.rows,altRows)<.96){
    edition={x:p.x,rows:p.rows,kind:p.kind}
   }
  }
 }
 if(budgetHit)note('CPU_BUDGET')
 if(diagnose)diagnose({analysisMs,elapsedMs:Date.now()-started,format:requested||'unknown',fps:target||0,
  health,quality:item.clean,hashMatched:item.score===100,profile:!!profile,languages:timedRefs.map(x=>x.lang),clock:clockPlan?.shifts,pairedCuts:!!mainCut,uncertain:partialPlan?.uncertain||0,candidates:pool.length,references:refsToCheck.length,independent:voters.length,
  agreement:Math.round(item.agreement*100)/100,exactHash:item.score===100,
  segments:advanced?.segments,correction:clockPlan?'clock':advanced?'warp':main.url.includes('/readzones')?'zones':local?'cuts':fix?.at?'step':fix?'adjusted':mode,
  proposals:evidence.map(({ref,f})=>({count:ref.rows.length,shift:f.shift,rate:f.scale,score:Math.round(f.score*100),independent:voters.includes(ref),audit:auditCache.get(ref)?.get(f)})),
  shiftMs:fix?.shift||0,rate:advanced?.scale||fix?.scale||1,disc:!!edition,sourceChecks:auditCache.size})
 const endMain=primary.item.rows.at(-1).a
 if(!keepOriginal&&proEnabled&&item.score<90&&!profile&&!clockPlan&&(!mainCut||!targetCut)){
  const mixed=!targetCut&&catalogue.some(x=>x.tr&&['directorscut','specialedition','extended'].includes(family(x.info)))
  const uncertain=!mainCut&&targetCut&&family(item.info)!==targetCut
  const repeated=altSource===item&&!fix&&!local&&!edition&&mode==='unverified'
  if(mixed||uncertain||repeated||(!targetCut&&remux)){
   const duration=mixed||(!targetCut&&remux)?await theatricalDuration(id,net):0
   const tooLong=duration&&endMain>duration*60000*1.025
   if(uncertain||tooLong||repeated){
    const desired=targetCut||(tooLong?'theatrical':'')
    const backup=tooLong||uncertain?fallback(desired):[]
    const pro=await firstValid(directPro(desired),Promise.resolve(backup))
    if(pro.length&&(tooLong||uncertain)){
     if(tooLong&&!targetCut){
      const fallback=await entry(primary.item,'Alternatif',undefined,'original')
      pro.splice(1,1,fallback)
     }
     diagnose?.({health,correction:'pro'})
     return reply({subtitles:pro})
    }
    if(pro.length&&repeated){
     alt={...pro[0],label:'Türkçe · SubSync TR · Alternatif'}
    }
   }
  }
 }
 const fragment=x=>m[2]==='movie'&&!part(name)&&endMain>2700000&&x?.rows.at(-1)?.a<endMain*.78
 const duplicate=mainCut&&targetCut&&(main.url===alt.url||main.id.replace('tr12-1-','tr12-2-')===alt.id)
 const subtitles=duplicate||fragment(altSource)?[main]:[main,alt]
 if(mode==='unverified'&&!refsToCheck.length)note('NO_REFERENCE')
 save(net,primary.item,primary.pin,primary.kind)
 if(fragment(edition?.x))edition=undefined
 if(edition){
  const third=await entry(edition.x,'BluRay',edition.fix,edition.kind)
  if(third.url!==main.url&&third.url!==alt.url)subtitles.push(third)
 }

 return reply({subtitles})
}
const palRate=25/23.976
function palRows(rows){
 return rows.map(r=>({...r,a:Math.round(r.a*palRate),b:Math.round(r.b*palRate)}))
}
function serve(rows,fix,kind,ext){
 if(/^readpal(?:original|zones[0-9a-u]{4,48})$/.test(kind)){
  rows=palRows(rows)
  kind=kind.replace('readpal','read')
 }
 if(/^(?:read)?clock/.test(kind||'')){
  rows=applyClock(rows,kind)
  if(!rows)return reply({},400)
  kind='readadjusted'
 }
 if(/^(?:read)?warp/.test(kind||'')){
  rows=applyWarp(rows,kind)
  if(!rows)return reply({},400)
  kind='readadjusted'
 }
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

 if(kind==='late')rows=lateOnly(rows)
 const mode=['matched','aligned','adjusted','consensus','original','late','unverified'].includes(kind)?kind:'unverified'
 const res=ext==='ass'?new Response(ass(rows,fix),{headers:{...cors,'content-type':'text/x-ssa; charset=utf-8','x-subsync':mode}}):vtt(render(rows,fix),mode)
 res.headers.set('cache-control','private, max-age=14400')
 return res
}
export default {fetch:request=>handle(request)}
