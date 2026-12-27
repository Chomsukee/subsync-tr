import {family} from './edition.mjs'
import {groupOf} from './quality.mjs'
// Do not erase credits or post-credit scenes. Only ignore isolated credit metadata for runtime.
export function dialogueEnd(rows){
 let i=rows.length-1
 while(i>0&&i>=rows.length-3){
  const r=rows[i]
  if(!/(?:çevir(?:i|men|en)|altyaz[ıi]\s*[:\-]|subtitles? by|translated by|opensubtitles\.|senkron[: ])/iu.test(r.body||''))break
  i--
 }
 return rows[i]?.a||0
}
export function overlapByRegion(rows,ref,n=6,tol=450){
 const z=Array.from({length:n},()=>[0,0])
 const end=dialogueEnd(rows)
 let j=0
 for(const r of rows){
  if(r.a>end)break
  const b=z[Math.min(n-1,Math.floor(n*r.a/(end||1)))]
  b[1]++
  while(ref[j]?.a<r.a-tol)j++
  if(ref[j]?.a<=r.a+tol){j++;b[0]++}
 }
 return z
}
export function tailOK(before,after,ref){
 if(!after||before.length<180)return true
 const start=dialogueEnd(before)-1100000
 const idx=before.findIndex(x=>x.a>=start)
 if(idx<0||before.length-idx<18)return true
 const hits=r=>overlapByRegion(r.slice(idx),ref,1,450)[0][0]
 return hits(after)+Math.max(2,(before.length-idx)*.035)>=hits(before)
}
// Keep only one ballot per near-identical timeline. Resolution alone cannot validate a cue.
export function timelineChoice(pool,refs,name){
 if(pool.length<2||pool.some(x=>x.score>=90)||!/(2160p|1080p|720p)/i.test(name))return
 const resolution=name.match(/2160p|1080p|720p/i)[0].toLowerCase()
 const platform=name.match(/\b(amzn|nf|dsnp|atvp|hmax)\b/i)?.[0]?.toLowerCase()
 const candidates=refs.filter(r=>r.rows.length>=150&&r.info.toLowerCase().includes(resolution)&&
  (!platform||r.info.toLowerCase().split(/[^a-z0-9]+/).includes(platform))&&family(r.info)===family(name))
 const groups=[]
 for(const r of candidates.slice(0,6)){
  if(!groups.some(g=>g.fps===r.fps&&overlapByRegion(g.rows,r.rows,1,180)[0][0]>.94*Math.max(g.rows.length,r.rows.length)))groups.push(r)
 }
 const votes=new Set()
 for(const g of groups){
  const scores=pool.filter(t=>family(t.info)===family(name)&&(!t.fps||!g.fps||t.fps===g.fps)&&t.rows.length>=150).map(t=>{
   const z=overlapByRegion(t.rows,g.rows)
   const score=z.reduce((s,b)=>s+b[0],0)/Math.max(t.rows.length,g.rows.length)
   return {t,score,ok:z.filter(b=>b[1]>=10).length>=4&&z.every(([h,n])=>n<10||h/n>=.78)}
  }).filter(v=>v.ok&&v.score>=.88).sort((a,b)=>b.score-a.score)
  if(scores[0])votes.add(scores[0].t)
 }
 if(votes.size===1)return [...votes][0]
}
export async function fileKey(name){
 if(!name)return ''
 const bytes=new TextEncoder().encode(name.trim().toLowerCase())
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
}
