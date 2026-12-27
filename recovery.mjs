import {parse} from './timing.mjs'
import {family,part,complete} from './edition.mjs'
import {fpsOf} from './analysis.mjs'
import {bundles,joinParts,shorten,corroborate} from './conversion.mjs'
import {personal} from './memory.mjs'
import {distinct,track} from './providers.mjs'

const end=x=>x.rows.at(-1)?.a||0
const allowed=x=>!x.forced&&x.fmt!=='CAM'&&!/commentary|fan[ ._-]*edit|trailer|signs[ ._-]*only/i.test(x.info)
const donorCuts={
 theatrical:['directorscut','extended','specialedition','ultimatecut','unrated','redux'],
 finalcut:['redux','extended','directorscut']
}
// Expensive work runs only on a miss. The request replays from its own sources
// after a cold start. The caller compares the output pin before serving.
export async function recoverMovie({scope,name,catalogue,multilingual,net,minutes,expired}){
 const target=family(name)
 if(part(name)||expired())return
 const own=await personal(net,scope,target)
 if(own){
  const rows=parse(own)
  if(rows.length>=40&&rows.length<=5000)return {rows,method:'personal'}
 }
 const pool=catalogue.filter(allowed)
 const refs=[...pool.filter(x=>!x.tr),...multilingual.filter(allowed)]
  .filter(x=>complete(x,name)&&(!family(x.info)||family(x.info)===target)&&
   (!fpsOf(name)||!x.fps||Math.abs(x.fps-fpsOf(name))<100))
 const named=refs.filter(x=>family(x.info)===target)
 if(!named.length)return
 const groups=bundles(pool,name).slice(0,2)
 const donors=pool.filter(x=>x.tr&&complete(x,name)&&donorCuts[target]?.includes(family(x.info)))
 if(!groups.length&&!donors.length)return
 const order=x=>(family(x.info)===target?100:0)+(x.fps===23976?15:0)+(x.fmt==='BluRay'?8:0)+(/1080p/i.test(x.info)?5:0)
 const selected=[]
 for(const x of refs.sort((a,b)=>order(b)-order(a))){
  if(selected.some(y=>y.lang===x.lang))continue
  selected.push(x)
  if(selected.length>=10)break
 }
 const read=async x=>({...x,rows:await track(x,net)})
 const valid=x=>x.rows.length>=240&&(!minutes||(end(x)>minutes*48000&&end(x)<minutes*60000+60000))
 const tracks=distinct((await Promise.all(selected.map(read))).filter(valid))
 const anchors=tracks.filter(x=>family(x.info)===target)
 if(!anchors.length||expired())return
 for(const g of groups){
  const parts=(await Promise.all(g.map(read))).map(x=>x.rows)
  for(const ref of anchors.slice(0,2)){
   const fps=g[0].fps
   const scale=fps&&ref.fps?fps/ref.fps:1
   if(scale<.95||scale>1.05)continue
   const rows=joinParts(parts,ref.rows,scale)
   if(rows)return {method:'parts',rows}
  }
 }
 if(!donors.length||tracks.length<2||expired()||target==='theatrical'&&!minutes)return
 const long=distinct((await Promise.all(donors.slice(0,6).map(read))).filter(x=>x.rows.length>=300))
 let best
 for(const ref of anchors.slice(0,2)){
  const checks=tracks.filter(r=>r.lang!==ref.lang&&Math.abs(end(r)-end(ref))<30000)
  if(!checks.length)continue
  for(const x of long){
   if(expired())return best
   if(x.fps&&ref.fps&&Math.abs(x.fps-ref.fps)>100)continue
   const plan=shorten(x.rows,ref.rows)
   if(plan&&checks.some(r=>corroborate(plan.rows,ref,r))){
    if(!best||plan.held.mean+plan.held.min>best.held.mean+best.held.min)best={method:'edit',rows:plan.rows,segments:plan.spans.length,held:plan.held}
   }
  }
 }
 return best
}
