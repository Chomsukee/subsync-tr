import {sceneAudit} from './analysis.mjs'
const median=a=>a.sort((x,y)=>x-y)[a.length>>1]
const standard=[1,1001/1000,1000/1001,24/25,25/24,960/1001,1001/960]

// Radix-2 FFT on bounded, zero-padded subtitle occupancy vectors.
function fft(re,im,sign){
 const n=re.length
 for(let i=1,j=0;i<n;i++){
  let bit=n>>1
  while(j&bit){j^=bit;bit>>=1}
  j|=bit
  if(i<j){
   const a=re[i],b=im[i]
   re[i]=re[j];im[i]=im[j];re[j]=a;im[j]=b
  }
 }
 for(let w=2;w<=n;w*=2){
  const c=Math.cos(sign*2*Math.PI/w),s=Math.sin(sign*2*Math.PI/w)
  for(let i=0;i<n;i+=w){
   let x=1,y=0
   for(let j=i;j<i+w/2;j++){
    const k=j+w/2,u=x*re[k]-y*im[k],v=y*re[k]+x*im[k]
    re[k]=re[j]-u;im[k]=im[j]-v;re[j]+=u;im[j]+=v
    const t=x*c-y*s;y=x*s+y*c;x=t
   }
  }
 }
}
export function correlation(rows,ref){
 const end=Math.max(rows.at(-1).b,ref.at(-1).b)
 const ms=Math.max(100,Math.ceil(end/64000))
 const n=2**Math.ceil(Math.log2(2*(end/ms+2)))
 function spectrum(track){
  const r=new Float64Array(n),i=new Float64Array(n)
  for(const {a,b} of track)r.fill(1,Math.floor(a/ms),Math.ceil(Math.min(b,a+6000)/ms))
  fft(r,i,-1)
  return [r,i]
 }
 const [a,b]=spectrum(rows),[c,d]=spectrum(ref)
 for(let i=0;i<n;i++){
  const v=a[i]*d[i]-b[i]*c[i]
  a[i]=a[i]*c[i]+b[i]*d[i];b[i]=v
 }
 fft(a,b,1)
 const limit=Math.min(n/2-1,Math.floor(90000/ms))
 let best=0
 for(let k=-limit;k<=limit;k++)if(a[(n+k)%n]>a[(n+best)%n])best=k
 return best*ms
}
function nearest(ref,t){
 let lo=0,hi=ref.length-1
 while(lo<hi){
  const m=(lo+hi)>>1
  if(ref[m].a<t)lo=m+1;else hi=m
 }
 return lo&&t-ref[lo-1].a<ref[lo].a-t?lo-1:lo
}
// Sample even cues only. Keep local timing anchors, allowing missing dialogue.
function anchors(rows,ref,scale,seed){
 const blocks=[]
 for(let start=0;start+24<=rows.length;start+=24){
  const bins=new Map()
  for(let i=start;i<start+24;i+=2){
   const t=rows[i].a*scale
   for(const center of Math.abs(seed)>15000?[seed,0]:[seed]){
   const j=nearest(ref,t+center-15000)
   for(let k=j;k<ref.length&&k<j+42&&ref[k].a<=t+center+15000;k++){
    const d=ref[k].a-t
    if(Math.abs(d)>90000||center===0&&seed!==0&&Math.abs(d-seed)<=15000)continue
    const bin=Math.round(d/250)
    if(!bins.has(bin))bins.set(bin,[])
    bins.get(bin).push(d)
   }
   }
  }
  let max=[]
  for(const offsets of bins.values())if(offsets.length>max.length)max=offsets
  if(max.length<5)continue
  const guess=median(max),pairs=[]
  let last=-1
  for(let i=start;i<start+24;i+=2){
   const t=rows[i].a*scale,j=nearest(ref,t+guess)
   if(j>last&&Math.abs(ref[j].a-t-guess)<300){
    pairs.push([rows[i].a,ref[j].a]);last=j
   }
  }
  if(pairs.length>=7)blocks.push(pairs)
 }
 return blocks
}
// Minimize within-block residuals. Each block has its own intercept, so an
// edit does not bias the global playback rate.
function longRate(blocks,base){
 const slopes=[]
 const span=Math.min(6,Math.floor(blocks.length/3))
 if(!span)return base
 for(let j=span;j<blocks.length;j++){
  const [x,y]=blocks[j-span][0],[u,v]=blocks[j][0]
  if(u>x)slopes.push((v-y)/(u-x))
 }
 const rate=median(slopes)
 return Math.abs(rate-base)<.003?Math.round(rate*1e7)/1e7:base
}
function optimize(blocks,base){
 const slopes=[]
 for(const b of blocks){
  const [x,y]=b[0],[u,v]=b.at(-1)
  if(u-x>15000)slopes.push((v-y)/(u-x))
 }
 if(!slopes.length)return base
 const center=median(slopes)
 if(Math.abs(center-base)>.003)return base
 const cost=s=>{
  let total=0
  for(const b of blocks){
   const [x,y]=b[0]
   for(const [u,v] of b)total+=Math.min(250,Math.abs(v-y-(u-x)*s))
  }
  return total
 }
 let lo=center-.001,hi=center+.001
 const phi=(Math.sqrt(5)-1)/2
 for(let i=0;i<19;i++){
  const a=hi-phi*(hi-lo),b=lo+phi*(hi-lo)
  if(cost(a)<cost(b))hi=b;else lo=a
 }
 const value=Math.round((lo+hi)*5e5)/1e6
 return standard.find(x=>Math.abs(value-x)<.000015)??value
}
function offsets(blocks,scale){
 const centers=blocks.map(b=>median(b.map(([x,y])=>y-x*scale))).sort((a,b)=>a-b)
 const clusters=[]
 for(const d of centers){
  if(!clusters.length||d-clusters.at(-1)[0]>260)clusters.push([])
  clusters.at(-1).push(d)
 }
 return clusters.sort((a,b)=>b.length-a.length).slice(0,16).map(c=>Math.round(median(c)))
}
// Viterbi path with a fixed cost for a new segment. The strongest previous
// state suffices for all transitions, avoiding a quadratic search.
function path(rows,ref,scale,states,penalty,partial=false){
 let uncertain=0
 const n=rows.length,m=states.length
 if(!m)return
 let scores=new Float64Array(m)
 const prev=new Uint8Array(n*m)
 for(let i=0;i<n;i+=2){
  const t=rows[i].a*scale,next=new Float64Array(m)
  let best=0
  for(let j=1;j<m;j++)if(scores[j]>scores[best])best=j
  for(let j=0;j<m;j++){
   const x=t+states[j],err=Math.abs(ref[nearest(ref,x)].a-x)
   const change=scores[best]-penalty>scores[j]
   prev[i*m+j]=change?best:j
   next[j]=(change?scores[best]-penalty:scores[j])+Math.max(0,1-err/500)
  }
  scores=next
 }
 let k=scores.indexOf(Math.max(...scores))
 const score=scores[k],parts=[]
 for(let i=(n-1)&~1;i>=0;i-=2){
  const p=prev[i*m+k]
  if(!i||p!==k)parts.unshift([i,states[k]])
  k=p
 }
 if(parts.length>16)return
 // Resolve the one-cue ambiguity at transitions; require anchors on both sides.
 // A translated pair can occupy a single reference cue. Confirm its outer
 // edges before using it in a surrounding window. Never infer a cut inside it.
 const grouped=(i,d)=>{
  const a=rows[i].a*scale+d,b=rows[i].b*scale+d
  const j=nearest(ref,a)
  const close=(x,y)=>Math.abs(x-y)<240
  if(j>0&&i>0){
   const prev=rows[i-1]
   if(close(prev.a*scale+d,ref[j-1].a)&&close(b,ref[j-1].b)&&ref[j-1].a<a&&ref[j-1].b>a)return true
  }
  if(i>0&&close(rows[i-1].a*scale+d,ref[j].a)&&close(b,ref[j].b)&&ref[j].a<a&&ref[j].b>a)return true
  return j>0&&close(a,ref[j-1].a)&&close(b,ref[j].b)&&ref[j].a<b
 }
 const hits=(i,d)=>{
  const t=rows[i].a*scale+d
  return Math.abs(ref[nearest(ref,t)].a-t)<=320
 }
 for(let j=1;j<parts.length;j++){
  const [i,d]=parts[j],old=parts[j-1][1]
  const exact=q=>q>0&&q<n&&hits(q-1,old)&&hits(q,d)&&!hits(q-1,d)&&!hits(q,old)
  const choices=[i-1,i].filter(exact)
  if(choices.length===1){parts[j][0]=choices[0];continue}
  // A missing cue can move the estimated boundary by several rows.
  // Require ordered evidence on each side. An absent reference casts no vote.
  let found=false
  for(const radius of [3,6,12]){
   const left=Math.max(parts[j-1][0]+12,i-radius)
   const right=Math.min((parts[j+1]?.[0]??n)-12,i+radius)
   const valid=[]
   for(let q=left;q<=right;q++){
    let before=0,after=0,wrong=0
    for(let k=0;k<10;k++){
     const l=q-1-k,r=q+k
     before+=Number(hits(l,old)||k>0&&grouped(l,old));after+=Number(hits(r,d)||k>0&&grouped(r,d))
     wrong+=Number(!hits(l,old)&&hits(l,d))+Number(!hits(r,d)&&hits(r,old))
    }
    if(before>=7&&after>=7&&wrong===0)valid.push(q)
   }
   const strong=valid.filter(exact)
   if(strong.length===1){parts[j][0]=strong[0];found=true;break}
   // Keep a one-cue uncertainty on an optional secondary track only.
   if(partial&&valid.length===2&&valid[1]===valid[0]+1&&
      !hits(valid[0],old)&&!hits(valid[0],d)&&hits(valid[0]-1,old)&&hits(valid[1],d)){
    parts[j][0]=valid[1];uncertain++;found=true;break
   }
  }
  if(!found)return
 }
 // Refine the coarse clusters independently, using only training cues.
 for(let j=0;j<parts.length;j++){
  const [start,d]=parts[j],end=parts[j+1]?.[0]??rows.length
  const votes=[]
  for(let i=start+start%2;i<end;i+=2){
   const t=rows[i].a*scale
   const delta=ref[nearest(ref,t+d)].a-t
   if(Math.abs(delta-d)<=350)votes.push(delta)
  }
  if(votes.length<(end-start)*.23)return
  parts[j][1]=Math.round(median(votes))
 }
 return {score,parts,scale,uncertain}
}

// Estimate a common speed using only within-segment covariance. This avoids
// interpreting a cut as drift, even with unmatched or jittery reference cues.
function refine(rows,ref,plan,penalty){
 const {parts,scale}=plan
 let xy=0,xx=0
 for(let j=0;j<parts.length;j++){
  const [start,d]=parts[j],end=parts[j+1]?.[0]??rows.length
  let n=0,mx=0,my=0
  for(let i=start+start%2;i<end;i+=2){
   const x=rows[i].a,y=ref[nearest(ref,x*scale+d)].a
   if(Math.abs(y-x*scale-d)>340)continue
   const dx=x-mx
   mx+=dx/++n;my+=(y-my)/n
   xy+=dx*(y-my);xx+=dx*(x-mx)
  }
 }
 if(!xx)return plan
 const ratio=Math.round(xy/xx*1e7)/1e7
 if(Math.abs(ratio-scale)>.001||ratio<.95||ratio>1.05)return plan
 const rate=standard.find(x=>Math.abs(ratio-x)<.000003)??ratio
 if(Math.abs(rate-scale)<1e-8)return plan
 const shifts=parts.map(([i,d],k)=>{
  const end=parts[k+1]?.[0]??rows.length
  return Math.round(d+(scale-rate)*rows[(i+end)>>1].a)
 })
 const improved=path(rows,ref,rate,shifts,penalty,!!plan.uncertain)
 return improved&&improved.score>plan.score?improved:plan
}
function encode({scale,parts}){
 return 'warp'+Math.round(scale*1e8)+'x'+parts.map(([i,d])=>i+'d'+(90000+d)).join('s')
}
export function applyWarp(rows,kind){
 const match=/^(?:read)?warp(\d{8,9})x(0d\d{1,6}(?:s\d{1,4}d\d{1,6}){0,15})$/.exec(kind)
 if(!match)return null
 const scale=Number(match[1])/1e8
 if(scale<.95||scale>1.05)return null
 const parts=match[2].split('s').map(p=>p.split('d').map(Number))
 if(parts.some(([i,d],k)=>d>180000||i>=rows.length||k&&i<=parts[k-1][0]))return null
 let k=0
 const out=[]
 for(const [i,r] of rows.entries()){
  const change=i===parts[k+1]?.[0]
  if(change)k++
  const shift=parts[k][1]-90000
  const a=Math.round(r.a*scale)+shift,b=Math.round(r.b*scale)+shift
  if(a<0||b<=a||b>=86400000||i&&a<out[i-1].a)return null
  if(change&&a<=out[i-1].b){
   const prev=out[i-1],duration=prev.b-prev.a
   const available=a-prev.a-40
   if(prev.b-a>300||available<Math.max(650,.65*duration,Math.min(duration,(prev.body||'').length*45)))return null
   prev.b=a-40
  }
  out.push({...r,a,b})
 }
 return out
}
function quality(rows,ref){
 let last=-1,hits=0,sum=0
 for(let i=1;i<rows.length;i+=2){
  const t=rows[i].a,j=nearest(ref,t),e=Math.abs(ref[j].a-t)
  if(j>last&&e<=450){last=j;hits++;sum+=1-e/600}
 }
 return {hits,score:sum/Math.floor(rows.length/2)}
}
export function validated(rows,ref,adjusted,parts){
 if(!adjusted||!sceneAudit(rows,ref,adjusted))return false
 const old=quality(rows,ref),current=quality(adjusted,ref)
 if(current.score<.58||current.score-old.score<.12||current.hits<=old.hits)return false
 for(let j=0;j<parts.length;j++){
  const start=parts[j][0],end=parts[j+1]?.[0]??rows.length
  if(end-start<28)return false
  const first=start+start%2
  const before=quality(rows.slice(first,end),ref),after=quality(adjusted.slice(first,end),ref)
  if(after.score<.50||after.score<before.score-.03)return false
 }
 return true
}
export function solve(rows,ref,{expired=()=>false,penalty=6,partial=false}={}){
 if(rows.length<96||rows.length>5000||ref.length<rows.length*.55||ref.length>rows.length*1.7||expired())return null
 const seed=correlation(rows,ref)
 const plans=[],seen=new Set()
 for(const base of [1,24/25,25/24,960/1001,1001/960]){
  if(expired())return null
  const blocks=anchors(rows,ref,base,base===1?seed:0)
  if(blocks.length<Math.max(3,rows.length/60))continue
  const scales=[base,optimize(blocks,base),longRate(blocks,base)]
  if(base===1)scales.push(1001/1000,1000/1001)
  for(const scale of scales){
   if(seen.has(scale)||scale<.95||scale>1.05)continue
   seen.add(scale)
   if(expired())return null
   const plan=path(rows,ref,scale,offsets(blocks,scale),penalty,partial)
   if(plan&&plan.score>=rows.length*.23)plans.push(refine(rows,ref,plan,penalty))
  }
  if(plans.some(p=>p.score>=rows.length*.425))break
 }
 const [best,second]=plans.sort((a,b)=>b.score-a.score)
 if(!best||expired())return null
 const kind=encode(best),out=applyWarp(rows,kind)
 if(!validated(rows,ref,out,best.parts))return null
 if(second&&best.score-second.score<rows.length*.012){
  const other=applyWarp(rows,encode(second))
  if(other&&other.some((r,i)=>Math.abs(r.a-out[i].a)>450))return null
 }
 return {kind,rows:out,scale:best.scale,segments:best.parts.length,uncertain:best.uncertain}
}
