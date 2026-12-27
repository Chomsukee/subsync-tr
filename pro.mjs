import {quality,groupMatch} from './quality.mjs'
import {parse} from './timing.mjs'
import {part,family} from './edition.mjs'
import {nearCopy,affinityScore} from './analysis.mjs'
import {coverage} from './conversion.mjs'
import {limited,format,rank} from './providers.mjs'

const host='https://opensubtitlesv3-pro.dexter21767.com'
const cache=new WeakMap()
const cooling=new WeakMap()
export function retryDelay(value,now){
 if(!value)return 8000
 const delay=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-now
 return Number.isFinite(delay)?Math.max(1000,delay):8000
}
const end=rows=>rows.at(-1)?.a||0
async function read(net,url,decode){
 let c=cache.get(net)
 if(!c){c=new Map();cache.set(net,c)}
 const cached=c.get(url)
 if(cached?.until>Date.now())return cached.job
 const wait=(cooling.get(net)||0)-Date.now()
 if(wait>0){
  if(wait>2400)return []
  await new Promise(resolve=>setTimeout(resolve,wait+25))
  if((cooling.get(net)||0)>Date.now())return []
  if(c.get(url)?.until>Date.now())return c.get(url).job
 }
 const job=(async()=>{
  const options={redirect:'manual',signal:AbortSignal.timeout(6500)}
  let r=await net(new URL(url),options)
  if(r.status>=300&&r.status<400&&url.startsWith(host+'/')){
   await r.body?.cancel()
   const dest=new URL(r.headers.get('location'))
   if(dest.origin!=='https://opensubtitles.stremio.homes'||dest.username||dest.password||
      !dest.pathname.endsWith(url.slice(url.lastIndexOf('/subtitles/'))))return []
   r=await net(dest,options)
  }
  if(r.status===429){
   const now=Date.now()
   cooling.set(net,Math.max(cooling.get(net)||0,now+retryDelay(r.headers.get('retry-after'),now)))
  }
  if(!r.ok||!r.body)return []
  const raw=await limited(r.body)
  let text=new TextDecoder().decode(raw)
  if(text.includes('\ufffd'))text=new TextDecoder('windows-1254').decode(raw)
  return decode(text)
 })().catch(()=>[])
 if(c.size>=40)c.delete(c.keys().next().value)
 c.set(url,{job,until:Date.now()+900000})
 const value=await job
 if(!value.length&&c.get(url)?.job===job)c.get(url).until=Date.now()+3000
 return value
}
export function allowedPro(url){
 try{
  const u=new URL(url)
  return u.origin==='https://opensubtitles.stremio.homes'&&!u.username&&!u.password&&u.pathname==='/sub.vtt/'&&!u.hash&&url.length<=4096
 }catch{return false}
}
export async function list(net,id,english=false,autoAdjustment=false){
 const config={langs:[english?'english':'turkish'],source:'all',aiTranslated:true,autoAdjustment}
 const path=host+'/'+btoa(JSON.stringify(config))+'/subtitles/'+(id.includes(':')?'series':'movie')+'/'+id+'.json'
 return read(net,path,text=>JSON.parse(text).subtitles.slice(0,300).filter(x=>
  x.lang===(english?'eng':'tur')&&typeof x.title==='string'&&/^\d{1,10}$/.test(x.sub_id)&&!x.ai_translated&&allowedPro(x.url)))
}
export function clean(text){
 if(/error getting sub|download limit reached|invalid subtitle id/i.test(text.slice(0,450)))return []
 const rows=parse(text)
 if(/OpenSubtitles v3\+/i.test(rows[0]?.body||''))rows.shift()
 return rows.length>=40&&rows.length<=5000?rows:[]
}
export function full(rows,turkish=true){
 const duration=end(rows)
 if(rows.length<40||duration<600000||rows.length<duration/75000||rows[0].a>duration*.3)return false
 const bars=[0,0,0,0,0,0]
 let tr=0,broken=0
 for(const r of rows){
  bars[Math.min(5,Math.floor(6*r.a/duration))]++
  if(/[ışğİŞĞ]|\b(ben|sen|bir|ve|ama|ne|için|bu|çok|benim|evet|değil)\b/i.test(r.body))tr++
  if(/�/.test(r.body)||r.b-r.a>60000)broken++
 }
 return bars.filter(n=>n>=2).length>=5&&broken<rows.length*.04&&(!turkish||tr>=rows.length*.17)
}
// Estimate a single opening offset on even positions and check held-out starts in six regions.
export function opening(rows,ref){
 if(rows.length<160||ref.length<160||Math.abs(end(rows)-end(ref))>250000)return
 const bins=new Map()
 let j=0
 for(let i=0;i<ref.length;i+=2){
  const t=ref[i].a
  while(j<rows.length&&rows[j].a<t-120000)j++
  for(let k=j;k<rows.length&&k<j+160&&rows[k].a<=t+120000;k++){
   const d=Math.round((rows[k].a-t)/100)
   bins.set(d,1+(bins.get(d)||0))
  }
 }
 const peaks=[...bins].sort((a,b)=>b[1]-a[1])
 if(!peaks.length||peaks[0][1]<ref.length*.055)return
 const d=peaks[0][0]*100
 if(peaks.some(([k,n])=>Math.abs(k*100-d)>700&&n>peaks[0][1]*.75))return
 const held=coverage(rows,ref,true,d)
 if(held.mean<.54||held.min<.32)return
 return {shift:-d,...held}
}
export function preference(x,extra){
 const name=extra.get('filename')||''
 const exact=rank({movieReleaseName:x.title,videoHash:typeof x.moviehash==='string'?x.moviehash:''},extra)
 return exact*10+affinityScore(name,{info:x.title},0)*6+(format(name)===format(x.title)?8:0)+
  (/extended[ ._-]cut/i.test(x.title)?24:0)+(x.from_trusted?4:0)+(/blu[ ._-]?ray/i.test(x.title)?6:0)
}
function suitable(x,target,explicit){
 if(part(x.title)||/part[ ._-]?0?[1-9][ ._-]+(?:blu|1080p|720p|remux)/i.test(x.title)||/forced|foreign[ ._-]*parts|signs[ ._-]*only|commentary|fan[ ._-]*edit|trailer/i.test(x.title))return false
 const tag=family(x.title)
 return tag===target||(!explicit&&!tag)
}
export async function proTrack(net,id,sub,autoAdjustment=false){
 const x=(await list(net,id,false,autoAdjustment)).find(v=>String(v.sub_id)===String(sub))
 return x?read(net,x.url,clean):[]
}
export async function selectPro(net,id,extra,target,minutes,deadline=Date.now()+8500){
 const pool=await list(net,id)
 const exact=pool.filter(x=>suitable(x,target,true))
 const options=(exact.length?exact:target==='theatrical'&&minutes?pool.filter(x=>suitable(x,target,false)):[])
  .sort((a,b)=>preference(b,extra)-preference(a,extra))
 if(!options.length)return []
 // For anonymous theatrical releases diversify across resolution and uploader.
 if(!exact.length&&target==='theatrical'){
  const alternative=pool.find(x=>options.includes(x)&&format(x.title)==='BluRay'&&
   /(?:19|20)\d\d/.test(x.title)&&!/[ ._-]part[ ._-]?\d/i.test(x.title))
  if(alternative)options.unshift(alternative)
 }
 const seen=new Set()
 const selected=options.filter(x=>!seen.has(x.title)&&seen.add(x.title)).slice(0,4)
 // Compare up to two valid tracks when the first has weak release evidence.
 const candidates=[]
 for(const x of selected){
  if(Date.now()>=deadline)break
  const rows=await read(net,x.url,clean)
  if(!full(rows))continue
  const ratio=minutes?end(rows)/(minutes*60000):0
  if(minutes&&target==='theatrical'&&(ratio<.87||ratio>1.015))continue
  if(minutes&&['extended','ultimatecut','finalcut'].includes(target)&&ratio<1.005)continue
  const cleanScore=quality(rows)
  candidates.push({x,rows,cleanScore})
  const strong=family(x.title)===target&&!!target||groupMatch(extra.get('filename'),{info:x.title})||preference(x,extra)>=900
  if(candidates.length>=2||strong&&cleanScore>.82||Date.now()+850>=deadline)break
 }
 if(!candidates.length)return []
 // Fully labelled native tracks stay intact. Reserve extra requests for
 // ambiguous matches and releases with a large difference in running time.
 const first=candidates[0]
 const uncertain=candidates.length>1||!family(first.x.title)||(minutes&&Math.abs(end(first.rows)-minutes*60000)>600000)
 const needCheck=uncertain&&Date.now()<deadline&&['theatrical','finalcut'].includes(target)
 const refs=needCheck?list(net,id,true).then(a=>Promise.all(a.filter(x=>suitable(x,target,true))
  .sort((a,b)=>preference(b,extra)-preference(a,extra)).slice(0,2).map(async x=>({x,rows:await read(net,x.url,clean)})))):[]
 let timer
 const checked=await Promise.race([refs,new Promise(resolve=>{timer=setTimeout(()=>resolve([]),1600)})])
 clearTimeout(timer)
 const anchors=checked.filter(r=>full(r.rows,false))
 const result=[]
 for(const {x,rows,cleanScore} of candidates){

  const votes=anchors.map(r=>({...r,match:opening(rows,r.rows)})).filter(r=>r.match)
  const support=votes.sort((a,b)=>b.match.mean-a.match.mean)[0]?.match.mean||0
  if(!family(x.title)&&target&&!minutes&&!support)continue
  const value=preference(x,extra)+support*30+cleanScore*32
  result.push({sub:String(x.sub_id),rows,value,shift:0,support})
  // Large offsets require two distinct references for the same cut, never a film rule.
  const vote=votes[0]
  if(vote&&Math.abs(vote.match.shift)>500&&vote.match.mean>.68&&rows[0].a+vote.match.shift>=0&&
   votes.some(v=>v!==vote&&!nearCopy(v.rows,vote.rows)&&Math.abs(v.match.shift-vote.match.shift)<300&&v.match.mean>.65)){
   result.push({sub:String(x.sub_id),rows,value:value-1,shift:vote.match.shift,support})
  }
 }
 result.sort((a,b)=>b.value-a.value)
 const best=result[0]
 if(!best)return []
 const backup=result.find(x=>x!==best&&x.rows.length>=best.rows.length*.65&&
   (x.sub===best.sub||!nearCopy(x.rows,best.rows)))
 return backup?[best,backup]:[best]
}
