import {median} from './providers.mjs'
import {overlap,fit} from './timing.mjs'
import {nearCopy,sceneAudit} from './analysis.mjs'
import {cut} from './edition.mjs'
export const needsMove=f=>f.at||f.scale!==1||Math.abs(f.shift)>180
export function transform(rows,f){
 return rows.map(r=>({a:Math.round(r.a*f.scale+f.shift+(r.a>=f.at?f.delta:0))}))
}
export function consensusFit(evidence,end,passes=()=>true){
 const compatible=evidence.filter(x=>x.ref.compatible)
 if(compatible.length<2)return null
 const delta=(a,b)=>!!a.at!==!!b.at||(a.at&&Math.max(a.at,b.at)>Math.min(a.lastPossible,b.lastPossible))?Infinity:Math.max(Math.abs(a.shift-b.shift),Math.abs(a.shift-b.shift+(a.scale-b.scale)*end+(a.delta||0)-(b.delta||0)))
 // A mirror cannot create a majority. Conflicting timestamps on copies are ambiguous.
 const unique=[]
 for(const x of compatible.slice().sort((a,b)=>b.ref.weight-a.ref.weight)){
  const prev=unique.find(y=>shiftedCopy(x.ref.rows,y.ref.rows)||nearCopy(x.ref.rows,y.ref.rows))
  if(!prev)unique.push(x)
  else if(delta(prev.f,x.f)>320)return null
  else if(x.f.score>prev.f.score)unique[unique.indexOf(prev)]=x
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
 return adjusted&&sceneAudit(rows,ref,adjusted)?{kind,rows:adjusted}:null
}
export function applyCuts(rows,kind){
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
export function discCut(s){return cut(s)}
export function discClass(s){
 return /(?:^|[^a-z0-9])(?:uhd|2160p|4k|bd[ ._-]?(?:66|100))(?![a-z0-9])/i.test(s)?2:/1080[pi]|720p|bd[ ._-]?(?:25|50)/i.test(s)?1:0
}
export function discValid(x,release,fps){
 return (x.fmt==='BluRay'||/bd[ ._-]?(?:mv|iso)|blu[ ._-]?ray/i.test(x.info)&&x.fmt!=='WEB')
 &&!x.forced&&!/forced|signs[ ._-]*only|foreign[ ._-]*parts|commentary/i.test(x.info)
 &&discCut(x.info)===discCut(release)&&(!fps||!x.fps||x.fps===fps)
}
export function discScore(x,release,fps,size){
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
  if(!sceneAudit(rows,ref,adjusted)||after.some((n,i)=>n<before[i]-2)||after.reduce((s,n,i)=>s+n-before[i],0)<rows.length*.035)return null
 }
 return {kind,rows:adjusted,hits,baseline,score:hits/rows.length}
}
export function applyZones(rows,kind){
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
