import {dialogueEnd,overlapByRegion,tailOK} from './evidence.mjs'
// 1.7: select local offsets on even cues and audit odd cues separately.
// Only timestamps participate. Never expose foreign subtitle bodies.
function baseline(rows,ref){
 const n=rows.length
 if(n<300||ref.length<n*.55||ref.length>n*1.65||Math.abs(rows.at(-1).a-ref.at(-1).a)>240000)return
 const shifts=[]
 let before=0,after=0,j=0
 for(let k=0;k<6;k++){
  const lo=Math.floor(n*k/6),hi=Math.floor(n*(k+1)/6)
  const hist=new Float64Array(81)
  for(let i=lo;i<hi;i+=2){
   const a=rows[i].a
   while(j<ref.length&&ref[j].a<a-4250)j++
   for(let p=j;p<ref.length&&p<j+10&&ref[p].a<=a+4250;p++){
    const x=(ref[p].a-a)/100+40
    for(let h=Math.max(0,Math.ceil(x-2.5));h<=Math.min(80,x+2.5);h++)hist[h]+=1-Math.abs(h-x)/3
   }
  }
  const best=Math.max(...hist),b=hist.indexOf(best),d=(b-40)*100
  if(best<(hi-lo)*.16||hist.some((s,h)=>Math.abs(h-b)>=6&&s>best*.88))return
  shifts.push(d)
 }
 if(Math.max(...shifts)-Math.min(...shifts)>1500||shifts.some((d,i)=>i&&Math.abs(d-shifts[i-1])>900))return
 const kind='clock'+shifts.map(d=>String(d/100+40).padStart(2,'0')).join('')
 const out=applyClock(rows,kind)
 if(!out)return
 function audit(track){
  let p=0
  return shifts.map((_,k)=>{
   let hits=0,total=0
   for(let i=Math.floor(n*k/6)+1;i<Math.floor(n*(k+1)/6);i+=2){
    const a=track[i].a
    while(p<ref.length&&ref[p].a<a-350)p++
    if(p<ref.length&&ref[p].a<=a+350){hits++;p++}
    total++
   }
   return hits/total
  })
 }
 const old=audit(rows),now=audit(out)
 if(now.some((x,i)=>x<.4||x<old[i]-.035))return
 before=old.reduce((a,b)=>a+b)/6
 after=now.reduce((a,b)=>a+b)/6
 if(after<.59||after-before<.12)return
 return {rows:out,kind,score:after,shifts}
}
export function applyClock(rows,kind){
 const adaptive=/^(?:read)?clock([sj])((?:\d{2}){6,16})$/.exec(kind)
 if(adaptive){
  const ds=adaptive[2].match(/../g).map(v=>(Number(v)-40)*100)
  if(rows.length<300||ds.some(d=>Math.abs(d)>4000))return
  const end=dialogueEnd(rows)
  let last=-1
  const out=[]
  for(const r of rows){
   const t=Math.min(ds.length-1,Math.max(0,r.a/end*ds.length-.5)),k=Math.floor(t)
   const d=adaptive[1]==='j'?ds[Math.round(t)]:Math.round(ds[k]+(ds[Math.min(k+1,ds.length-1)]-ds[k])*(t-k))
   if(r.a+d<0||r.a+d<last)return
   last=r.a+d;out.push({...r,a:last,b:r.b+d})
  }
  return out
 }
 const m=/^(?:read)?clock(\d{12})$/.exec(kind)
 if(!m||rows.length<300)return
 const shifts=m[1].match(/../g).map(s=>(Number(s)-40)*100)
 if(shifts.some(d=>Math.abs(d)>4000))return
 let last=-1
 const out=[]
 for(let i=0;i<rows.length;i++){
  const r=rows[i],x=Math.max(0,Math.min(5,(i+.5)*6/rows.length-.5)),k=Math.floor(x)
  const d=Math.round(shifts[k]+(shifts[Math.min(k+1,5)]-shifts[k])*(x-k))
  if(r.a+d<0||r.a+d<last)return
  last=r.a+d
  out.push({...r,a:last,b:r.b+d})
 }
 return out
}
export function localClock(rows,ref){
 const old=baseline(rows,ref)
 if(rows.length<300||Math.abs(dialogueEnd(rows)-dialogueEnd(ref))>240000)return old
 const end=dialogueEnd(rows)
 const n=Math.max(6,Math.min(16,Math.floor(rows.length/72),Math.ceil(end/600000)))
 const hist=Array.from({length:n},()=>new Float64Array(81)),counts=Array(n).fill(0)
 let j=0
 for(let i=0;i<rows.length;i+=2){
  const t=rows[i].a,k=Math.min(n-1,Math.floor(n*t/end))
  counts[k]++
  while(ref[j]?.a<t-4100)j++
  for(let p=j;p<j+12&&ref[p]?.a<=t+4100;p++){
   const b=40+Math.round((ref[p].a-t)/100)
   for(let a=Math.max(0,b-1);a<=Math.min(80,b+1);a++)hist[k][a]+=a===b?1:.6
  }
 }
 const shifts=[]
 for(let k=0;k<n;k++){
  const peak=Math.max(...hist[k]),b=hist[k].indexOf(peak)
  if(counts[k]<12||peak<counts[k]*.29||hist[k].some((v,h)=>Math.abs(h-b)>5&&v>peak*.84))return old
  shifts.push((b-40)*100)
 }
 if(Math.max(...shifts)-Math.min(...shifts)>1500)return old
 const odd=a=>a.filter((_,i)=>i%2)
 const audit=a=>overlapByRegion(odd(a),ref,n,350).map(([h,c])=>h/(c||1))
 const before=audit(rows),prior=old?audit(old.rows):before
 let best=old
 for(const style of ['s','j']){
  const kind='clock'+style+shifts.map(d=>String(d/100+40).padStart(2,'0')).join('')
  const out=applyClock(rows,kind)
  if(!out||!tailOK(old?.rows||rows,out,ref))continue
  const after=audit(out),score=after.reduce((a,b)=>a+b)/n
  if(after.some((v,i)=>v<.48||v<prior[i]-.035)||score<.66||score<(best?.score||0)+.025||
   score-before.reduce((a,b)=>a+b)/n<.14)continue
  best={kind,shifts,rows:out,score}
 }
 return best
}
