import {groupMatch} from './quality.mjs'
// Stateless timing analysis. No dialogue, account or release identifiers are logged.
export function fpsOf(name){
 const m=String(name).match(/(?:^|[^\d])(23[.,]97[6]?|24|25|29[.,]97|30)\s*fps\b/i)
 if(!m)return 0
 const fps=Math.round(1000*Number(m[1].replace(',','.')))
 return fps===23970?23976:fps
}
export function affinityScore(name,x,size){
 const token=(s,re)=>String(s).toLowerCase().match(re)?.[0]?.replace(/[ ._-]/g,'')
 const patterns=[/\b(?:amzn|nf|dsnp|hmax|atvp|netflix|amazon|hulu)\b/,/\b(?:720p|1080p|2160p)\b/,/\b(?:remux|web[ ._-]?dl|webrip)\b/]
 let score=size&&x.videoSize===size?4:0
 for(const re of patterns){
  const a=token(name,re),b=token(x.info,re)
  if(a&&b)score+=a===b?1:-1
 }
 if(groupMatch(name,x))score+=4
 return score
}
// Accept missing credits or isolated inserted cues, requiring a dominant constant lag.
export function nearCopy(a,b){
 const n=Math.max(a.length,b.length)
 if(n<60||Math.min(a.length,b.length)<n*.96)return false
 const votes=new Map()
 let j=0,best=0,hits=0
 const stride=Math.max(1,Math.floor(n/80))
 for(let i=0;i<a.length;i+=stride){
  const t=a[i].a
  while(j<b.length&&b[j].a<t-90000)j++
  for(let k=j;k<b.length&&k<j+80&&b[k].a<=t+90000;k++){
   const bin=Math.round((b[k].a-t)/40)
   const count=(votes.get(bin)||0)+1
   votes.set(bin,count)
   if(count>hits){hits=count;best=bin*40}
  }
 }
 if(hits<n/stride*.35)return false
 j=0;hits=0
 for(const r of a){
  const t=r.a+best
  while(j<b.length&&b[j].a<t-45)j++
  if(j<b.length&&b[j].a<=t+45){hits++;j++}
 }
 return hits>=n*.96
}
export function independent(refs){
 const out=[]
 for(const ref of refs){
  if(!out.some(x=>nearCopy(x.rows,ref.rows)))out.push(ref)
  if(out.length===4)break
 }
 return out
}
// Use occupied time, not just start counts. Merge overlapping intervals before comparing.
export function fingerprint(rows,ref){
 function intervals(track){
  const out=[]
  for(const r of track){
   const last=out.at(-1),end=Math.min(r.b??r.a+1000,r.a+6000)
   if(last&&r.a<=last.b)last.b=Math.max(last.b,end)
   else out.push({a:r.a,b:end})
  }
  return out
 }
 const a=intervals(rows),b=intervals(ref)
 let i=0,j=0,common=0
 while(i<a.length&&j<b.length){
  const x=a[i],y=b[j]
  common+=Math.max(0,Math.min(x.b,y.b)-Math.max(x.a,y.a))
  if(x.b<y.b)i++;else j++
 }
 const total=t=>t.reduce((s,r)=>s+r.b-r.a,0)
 return 2*common/Math.max(1,total(a)+total(b))
}
export function supportScore(rows,refs){
 const evidence=refs.map(x=>fingerprint(rows,x.rows)).sort((a,b)=>a-b)
 return evidence.length<2?0:evidence[Math.floor((evidence.length-1)/2)]
}
export function sceneAudit(rows,ref,adjusted){
 if(!adjusted||rows.length!==adjusted.length)return false
 function counts(track){
  let j=0
  return track.map(({a})=>{
   while(j+1<ref.length&&Math.abs(ref[j+1].a-a)<Math.abs(ref[j].a-a))j++
   if(j<ref.length&&Math.abs(ref[j].a-a)<=450){j++;return 1}
   return 0
  })
 }
 const old=counts(rows),next=counts(adjusted)
 let start=0,before=0,after=0
 for(let i=0;i<rows.length;i++){
  if(adjusted[i].a<0||i&&adjusted[i].a<adjusted[i-1].a)return false
  before+=old[i];after+=next[i]
  while(rows[i].a-rows[start].a>60000){before-=old[start];after-=next[start++]}
  if(before-after>=Math.max(4,before*.32))return false
 }
 return true
}
// Learn persistent offsets from even cues, validate on odd cues. Split only at
// supported transitions. Prefer a pause where the true boundary is ambiguous.
export function scenes(rows,ref){
 if(rows.length<96||rows.length>9999||ref.length<rows.length*.6||ref.length>rows.length*1.6)return null
 let j=0
 const offsets=rows.map(({a})=>{
  while(j<ref.length&&ref[j].a<a-4500)j++
  const out=[]
  for(let k=j;k<ref.length&&k<j+12&&ref[k].a<=a+4500;k++)out.push(ref[k].a-a)
  return out
 })
 function hit(i,d){return offsets[i].some(t=>Math.abs(t-d)<=350)}
 function peak(i){
  const bins=new Map()
  for(let k=i;k<i+32;k+=2)for(const d of offsets[k]){
   const b=Math.round(d/200)*200
   bins.set(b,(bins.get(b)||0)+1)
  }
  const sorted=[...bins].sort((a,b)=>b[1]-a[1])
  const [d,n]=sorted[0]||[0,0]
  if(n<11||sorted.some(([v,c])=>Math.abs(v-d)>400&&c>=n*.8))return
  return Math.abs(d)<=200?0:d
 }
 const runs=[]
 for(let i=0;i+32<=rows.length;i+=8){
  const d=peak(i)
  if(d===undefined)continue
  const prev=runs.at(-1)
  if(prev&&Math.abs(prev.d-d)<=200)prev.end=i+16
  else runs.push({d,start:i+16,end:i+16})
 }
 const stable=runs.filter(x=>x.end>x.start)
 if(stable.length<2||stable.length>6)return null
 const parts=[{i:0,d:stable[0].d}]
 for(let p=1;p<stable.length;p++){
  const a=stable[p-1],b=stable[p]
  if(Math.abs(a.d-b.d)<600||b.start-a.end>80)return null
  let best=-1,split=-1
  for(let i=a.end;i<=b.start;i++){
   if(rows[i].a+b.d<=rows[i-1].b+a.d)continue
   if(!hit(i-1,a.d)||!hit(i,b.d)||hit(i-1,b.d)||hit(i,a.d))continue
   let score=0
   for(let k=0;k<10;k++)score+=Number(hit(i-1-k,a.d))+Number(hit(i+k,b.d))
   if(score<17)continue
   score+=Math.min(.9,(rows[i].a-rows[i-1].b)/12000)
   if(score>best){best=score;split=i}
  }
  if(split<0)return null
  parts.push({i:split,d:b.d})
 }
 for(const [k,{i,d}] of parts.entries()){
  const end=parts[k+1]?.i??rows.length
  let count=0,gain=0,good=0
  for(let t=i+(i%2?0:1);t<end;t+=2){
   count++;good+=Number(hit(t,d));gain+=Number(hit(t,d))-Number(hit(t,0))
  }
  if(count<12||good<count*.7||d&&gain<count*.35)return null
 }
 return 'cuts'+parts.map(({i,d})=>i+'d'+(12000+d)).join('s')
}
