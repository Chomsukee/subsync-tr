import {fingerprint} from './analysis.mjs'

export function part(s){
 const m=String(s).match(/(?:^|[^a-z0-9])(?:cd|disc|disk)[ ._-]?0?([1-9])(?:[^a-z0-9]|$)/i)
 const segment=String(s).match(/(?:^|[ ._-])part[ ._-]?0?([1-9])(?:$|[ ._-])/i)
 if(segment&&/(?:19|20)\d\d|bluray|remux|brrip|dvdrip/i.test(String(s).slice(0,segment.index)))return +segment[1]
 const split=String(s).match(/(?:^|[ ._-])([1-9])of[2-9](?:$|[ ._-])/i)
 return Number(m?.[1]||split?.[1]||0)
}
export function cut(s){
 const text=String(s).toLowerCase()
  .replace(/\b(?:theactrical|theatricle|theatrical|theatricalcut|theatricalrelease|cinema[ ._-]+cut)\b/g,'theatrical')
  .replace(/(?:^|[ ._-])tc(?=[ ._-]+(?:blu[ ._-]?ray|1080p|2160p|remux))/g,' theatrical')
  .replace(/director['’]?s?[ ._-]+(?:edition|cut)\b/g,'directorscut')
  .replace(/\bext[ ._-]+(?:ed|edition)\b/g,'extended')
   .replace(/\b(?:exd|ext[ ._-]+edt|extendedcut)\b/g,'extended')
  .replace(/\bspecia[l]?[ ._-]+ed\b/g,'specialedition')
 const v=text.replace(/[^a-z0-9]/g,'')
 const tags=['directorscut','directorcut','dircut','extended','unrated','theatrical','finalcut','redux','specialedition','ultimatecut','alternatecut','internationalcut','uncut','remastered','restored','fanedit']
 const found=new Set(tags.filter(k=>v.includes(k)).map(k=>['directorcut','dircut'].includes(k)?'directorscut':k))
 if(/(?:^|[ ._-])dc(?:$|[ ._-])/.test(text)&&!/(?:^|[ ._-])dc[ ._-](?:comics|universe|league)/.test(text))found.add('directorscut')
 if(/(?:19|20)\d\d[ ._-]+coda\b/i.test(text))found.add('coda')
 if(/(?:19|20)\d\d.*[ ._-]ee(?:[ ._-]|$)/i.test(text))found.add('extended')
 return [...found].sort().join('+')
}
export function complete(track,release){
 const p=part(track.info)
 return (!p||p===part(release))&&!/(?:^|[ ._-])(?:trailer|commentary|signs[ ._-]?only)(?:$|[ ._-])/i.test(track.info)
}
export function family(info){
 return cut(info).split('+').filter(x=>x!=='restored'&&x!=='remastered').join('+')
}
// If no source names the requested edit, do not let an anonymous mirror of
// another cut win. Only act when two independent duration groups are visible.
export function incompatible(rows,foreign,plain){
 const end=rows.at(-1)?.a||0
 const known=foreign.filter(x=>x.rows.length>=300)
 const normal=plain.filter(x=>x.rows.length>=300)
 if(!known.length||!normal.length||!known.some(x=>normal.some(y=>Math.abs(x.rows.at(-1).a-y.rows.at(-1).a)>Math.max(300000,.10*y.rows.at(-1).a))))return false
 const matches=[...known,...normal].filter(x=>Math.abs(end-x.rows.at(-1).a)<90000)
 return matches.some(x=>fingerprint(rows,x.rows)>.80||
  (Math.abs(end-x.rows.at(-1).a)<30000&&fingerprint(rows,x.rows)>.65))
}
export function dualCatalog(list,name){
 const wanted=family(name)
 if(part(name)||!['','theatrical','directorscut'].includes(wanted))return false
 const refs=list.filter(x=>!x.tr&&!x.forced&&complete(x,name))
 return refs.filter(x=>family(x.info)==='directorscut').length>=2&&
 refs.filter(x=>!family(x.info)||family(x.info)==='theatrical').length>=2
}
// Measure timing support throughout the film. Near the end a good overall
// overlap can mask a different edit. Estimate one lag per window before scoring.
export function support(rows,ref){
 const blocks=Array.from({length:8},()=>[])
 let j=0
 for(let i=0;i<rows.length;i++){
  const t=rows[i].a
  while(j+1<ref.length&&Math.abs(ref[j+1].a-t)<Math.abs(ref[j].a-t))j++
  blocks[Math.floor(8*i/rows.length)].push(ref[j].a-t)
 }
 let lag=0
 const rates=blocks.map(a=>{
  a.sort((x,y)=>x-y)
  const center=a[a.length>>1]
  lag+=Math.abs(center)/8
  if(Math.abs(center)>1400)return 0
  return a.filter(d=>Math.abs(d-center)<=400).length/a.length
 })
 return {lag,tail:Math.min(...rates.slice(-2)),mean:rates.reduce((a,b)=>a+b,0)/8,min:Math.min(...rates)}
}
export function pairedCuts(tracks,name){
 const candidates=tracks.filter(x=>x.rows.length>=300&&complete(x,name)&&!x.forced&&x.fmt!=='CAM')
 const refs=candidates.filter(x=>!x.tr)
 const directors=refs.filter(x=>family(x.info)==='directorscut'&&x.fmt==='BluRay')
 if(!directors.length)return
 const primary=directors.find(x=>x.fps===23976)||directors[0]
 const ordinary=refs.filter(x=>['','theatrical'].includes(family(x.info))&&
   Math.abs(x.rows.at(-1).a-primary.rows.at(-1).a)<240000&&fingerprint(x.rows,primary.rows)<.62)
 // Unlabelled references can only identify a separate edition if corroborated.
 const distinct=ordinary.filter(x=>refs.some(y=>y!==x&&y.rows.length!==x.rows.length&&
  Math.abs(x.rows.at(-1).a-y.rows.at(-1).a)<150000&&fingerprint(x.rows,y.rows)>.7&&
  (family(x.info)==='theatrical'||ordinary.includes(y))))
 if(!distinct.length)return
 function best(group,dc){
  const scores=[]
  for(const x of candidates.filter(x=>x.tr)){
   const tag=family(x.info)
   if(dc&&!tag&&candidates.some(y=>y.tr&&y.fmt==='BluRay'&&family(y.info)==='directorscut'&&y.rows.length===x.rows.length))continue
   if(tag&&tag!==(dc?'directorscut':'theatrical'))continue
   for(const ref of group){
    const span=ref.rows.at(-1).a
    if(Math.abs(x.rows.at(-1).a-span)>Math.max(75000,.04*span)||x.rows.length<ref.rows.length*.52)continue
    if(x.fps&&ref.fps&&Math.abs(x.fps-ref.fps)>100)continue
    const similarity=fingerprint(x.rows,ref.rows)
    if(similarity<.65)continue
    const {min,mean,tail,lag}=support(x.rows,ref.rows)
    if(min<.29||tail<.40||mean<.50)continue
    scores.push({x,ref,value:similarity+mean-Math.min(.5,lag/1800)+tail*.6+min*.3+(x.fmt==='BluRay'?.035:0)})
   }
  }
  return scores.sort((a,b)=>b.value-a.value)[0]
 }
 const theatrical=best(distinct,false),director=best(directors,true)
 if(!theatrical||!director||fingerprint(theatrical.x.rows,director.x.rows)>.65)return
 return {theatrical,director}
}
