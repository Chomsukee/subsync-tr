import {family,part} from './edition.mjs'
import {nearCopy} from './analysis.mjs'

const end=a=>a.at(-1)?.a||0
const shift=(r,d,scale=1)=>({...r,a:Math.round(r.a*scale+d),b:Math.round(r.b*scale+d)})
function lower(rows,t){
 let l=0,r=rows.length
 while(l<r){const m=(l+r)>>1;if(rows[m].a<t)l=m+1;else r=m}
 return l
}
function residual(rows,t){
 const i=lower(rows,t)
 const a=rows[i]?.a??Infinity,b=rows[i-1]?.a??-Infinity
 return a-t<t-b?a-t:b-t
}
// Only even reference positions nominate offsets. Keep several modes per window.
function offsets(rows,ref,lo,hi,min,max){
 const bins=new Map()
 for(let i=lo+(lo%2);i<hi;i+=2){
  const t=ref[i].a
  for(let p=lower(rows,t+min);p<rows.length&&rows[p].a<=t+max;p++){
   const bin=Math.round((rows[p].a-t)/250)
   bins.set(bin,1+(bins.get(bin)||0))
  }
 }
 const peaks=[]
 for(const [k,n] of bins){
  const votes=n+(bins.get(k-1)||0)+(bins.get(k+1)||0)
  if(votes>=Math.max(4,(hi-lo)*.15))peaks.push([k*250,votes])
 }
 const chosen=[]
 for(const [d] of peaks.sort((a,b)=>b[1]-a[1])){
  if(chosen.some(v=>Math.abs(v-d)<800))continue
  const errors=[]
  for(let i=lo+(lo%2);i<hi;i+=2){
   const e=residual(rows,ref[i].a+d)
   if(Math.abs(e)<=440)errors.push(e)
  }
  if(errors.length>=4)chosen.push(d+errors.sort((a,b)=>a-b)[errors.length>>1])
  if(chosen.length===4)break
 }
 return chosen
}
export function coverage(rows,ref,odd=false,lag=0){
 const stats=Array.from({length:6},()=>[0,0])
 let j=0
 for(let i=odd?1:0;i<ref.length;i+=odd?2:1){
  const t=ref[i].a+lag,b=stats[Math.floor(i*6/ref.length)]
  b[1]++
  while(j<rows.length&&rows[j].a<t-450)j++
  if(rows[j]?.a<=t+450){b[0]++;j++}
 }
 const rates=stats.map(([a,b])=>a/(b||1))
 return {mean:rates.reduce((a,b)=>a+b,0)/6,min:Math.min(...rates)}
}
// Monotone deletion only. Never generate text or fill an unsupported scene.
export function shorten(rows,ref){
 const diff=end(rows)-end(ref)
 if(ref.length<240||ref.length>2700||rows.length<300||rows.length>4000||diff<45000||diff>2400000||diff>end(rows)*.38)return
 const states=new Set([0])
 for(let i=0;i<ref.length;i+=32){
  for(const d of offsets(rows,ref,i,Math.min(i+56,ref.length),-12000,diff+16000)){
   if(![...states].some(x=>Math.abs(x-d)<200))states.add(d)
  }
  if(states.size>150)return
 }
 const ds=[...states].sort((a,b)=>a-b)
 const path=[]
 let last=ds.map(d=>Math.abs(d)<20000?0:-12)
 for(let i=0;i<ref.length;i+=2){
  let best=-Infinity,idx=0
  const back=[]
  last=ds.map((d,k)=>{
   if(last[k]>best){best=last[k];idx=k}
   const jump=best-3.8>last[k]
   back.push(jump?idx:k)
   const e=Math.abs(residual(rows,ref[i].a+d))
   return (jump?best-3.8:last[k])+(e<=450?1-e/900:-.42)
  })
  path.push(back)
 }
 let k=last.indexOf(Math.max(...last))
 const spans=[]
 for(let i=path.length-1;i>=0;i--){
  const d=ds[k]
  if(!spans.length||spans[0].d!==d)spans.unshift({d,hi:Math.min(ref.length-1,i*2+1)})
  spans[0].lo=i*2
  k=path[i][k]
 }
 if(spans.length<2||spans.length>36||Math.abs(spans[0].d)>20000||Math.abs(spans.at(-1).d-diff)>25000)return
 const out=[]
 for(const {lo,hi,d} of spans){
  const hits=[]
  for(let i=lo;i<=hi;i+=2)if(Math.abs(residual(rows,ref[i].a+d))<=450)hits.push(i)
  if(hits.length<3||hits.length<(hi-lo+1)*.16)return
  const start=ref[lo].a-600,stop=ref[hi].a+600
  const first=lower(rows,start+d)
  for(let p=first;p<rows.length&&rows[p].a<=stop+d;p++){
   const row=shift(rows[p],-d)
   if(row.a<0||row.a<=end(out))continue
   if(p===first&&out.length&&out.at(-1).b>row.a){
    if(out.at(-1).b-row.a>550||row.a-out.at(-1).a<550)return
    out.at(-1).b=row.a-40
   }
   out.push(row)
  }
 }
 if(out.length<rows.length*.49||out.length>=rows.length||out.length<ref.length*.6||end(ref)-end(out)>18000)return
 const held=coverage(out,ref,true)
 if(held.mean<.85||held.min<.70||held.mean<coverage(rows,ref,true).mean+.2)return
 return {rows:out,held,spans}
}
export function corroborate(out,ref,other){
 if(other.lang===ref.lang||nearCopy(ref.rows,other.rows)||Math.abs(end(other.rows)-end(ref.rows))>30000)return false
 for(const lag of offsets(out,other.rows,0,other.rows.length,-8000,8000)){
  const c=coverage(out,other.rows,true,lag)
  if(c.mean>=.75&&c.min>=.6)return true
 }
 return false
}
export function bundles(list,name){
 const groups=new Map()
 for(const x of list){
  const n=part(x.info)
  if(!x.tr||!n||x.forced||family(x.info)!==family(name)||x.fmt==='CAM')continue
  const key=String(x.title||'').toLowerCase().replace(/(?:cd|disc|disk)[ ._-]?0?[1-9]\b/g,'').replace(/[^a-z0-9]/g,'')
  if(key.length<10)continue
  const id=[x.source,key,x.fps,x.fmt].join('|')
  if(!groups.has(id))groups.set(id,[])
  groups.get(id).push(x)
 }
 return [...groups.values()].map(g=>g.sort((a,b)=>part(a.info)-part(b.info)))
 .filter(g=>g.length>=2&&g.length<=4&&g.every((x,i)=>part(x.info)===i+1))
}
export function joinParts(parts,ref,scale=1){
 if(parts.length<2||parts.length>4||ref.length<240)return
 const out=[]
 for(const piece of parts){
  if(piece.length<60||piece.length>3000)return
  const rows=piece.map(r=>shift(r,0,scale))
  const guess=end(out)
  const ds=offsets(ref,rows,0,Math.min(rows.length,140),guess-90000,guess+180000)
  const fit=ds.map(d=>({d,...coverage(ref,rows,true,d)})).sort((a,b)=>b.mean-a.mean)
  if(!fit.length||fit[0].min<.5||fit[0].mean<.72||fit[1]?.mean>fit[0].mean-.12)return
  const moved=rows.map(r=>shift(r,fit[0].d))
  if(moved[0].a<0)return
  while(out.length&&moved.length&&moved[0].a<=end(out)+200){
   if(!out.slice(-12).some(x=>Math.abs(x.a-moved[0].a)<320&&x.body===moved[0].body))return
   moved.shift()
  }
  if(!moved.length||out.length&&moved[0].a<out.at(-1).b)return
  out.push(...moved)
 }
 const c=coverage(out,ref)
 if(out.length<=5000&&Math.abs(end(out)-end(ref))<30000&&c.mean>=.72&&c.min>=.5)return out
}
