import {handle,format,distinct,stepFit} from './worker.mjs'
import {readable,render,parse} from './timing.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const call=(path,net)=>handle(new Request(new URL(path,'https://example.org')),net)
const r=Array.from({length:550},(_,i)=>({a:6000+i*4900+(i*i*97%2039),b:7900+i*4900+(i*i*97%2039),body:'Test '+i}))
const shift=(delta,at=0)=>r.map((x,i)=>i<at?x:{...x,a:x.a+delta,b:x.b+delta})
function mock(...items){
 return async u=>u.pathname.endsWith('.json')?Response.json({subtitles:u.hostname.startsWith('tr-')?[]:items.map(([lang,filename,rows,fpsMilli],i)=>({lang,filename,fpsMilli,url:'https://subs5.strem.io/'+i+'.srt'}))}):new Response(render(items[Number(u.pathname[1])][2]))
}
const url='/subtitles/series/tt1234567:1:3/filename=Movie.BluRay.mkv.json'
const list=async(net,path=url)=>(await(await call(path,net)).json()).subtitles
const read=async(net,sub)=>parse(await(await call(sub.url,net)).text())
const tr=['tur','translation',r,24000]
const ref=['eng','Other.HYBRID.REMUX',shift(2300),23976]

function pair(all){
 assert.ok([2,3].includes(all.length))
 const s=all.slice(0,2)
 assert.equal(s.length,2)
 assert.deepEqual(s.map(x=>x.lang),['tur','tur'])
 assert.deepEqual(s.map(x=>x.label),['Türkçe · SubSync TR · Ana','Türkçe · SubSync TR · Alternatif'])
 assert.notEqual(s[0].id,s[1].id)
 assert.notEqual(s[0].url,s[1].url)
}
for(const name of ['BluRay','WEB-DL','1080p','REMUX']){
 test('two Turkish options · '+name,async()=>{
  const net=mock(tr,['tur','Other',shift(1400)],ref)
  const path=url.replace('BluRay',name)
  const s=await list(net,path)
  pair(s);assert.equal(s.length,3);assert.match(s[2].label,/BluRay/);assert.deepEqual(s,await list(net,path))
  for(const x of s)assert.equal((await read(net,x)).length,r.length)
 })
}
test('late distinct candidate wins over mirrored files',async()=>{
 const net=mock(...Array(9).fill(['tur','Movie.BluRay.mkv',r]),['tur','Other',shift(1900)])
 const s=await list(net)
 pair(s)
 assert.equal((await read(net,s[0]))[50].a,r[50].a)
 assert.equal((await read(net,s[1]))[50].a,r[50].a+1900)
})
test('highest score over first provider result',async()=>{
 const net=mock(['tur','Other.WEB-DL',shift(1500)],['tur','Movie.BluRay.mkv',r],['tur','other',shift(4000)])
 const s=await list(net);pair(s)
 assert.equal((await read(net,s[0]))[70].a,r[70].a)
})
test('single source preserves raw cue duration on alternate',async()=>{
 const short=r.map(x=>({...x,b:x.a+350}))
 const net=mock(['tur','Other',short])
 const s=await list(net);pair(s)
 const a=await read(net,s[0]),b=await read(net,s[1])
 assert.equal(a[30].a,b[30].a);assert.ok(a[30].b>b[30].b);assert.equal(b[30].b,short[30].b)
})
test('different text at same start retained',async()=>{
 const net=mock(['tur','Movie.BluRay.mkv',r],['tur','Other',r.map(x=>({...x,body:'Second'}))])
 const s=await list(net);pair(s)
 assert.equal((await read(net,s[1]))[100].body,'Second')
})
test('no subtitle no dummy rows',async()=>assert.deepEqual(await list(mock(ref)),[]))
test('temporary provider outage retains both URLs, scoped to episode',async()=>{
 let offline=false
 const source=mock(tr,['tur','Other',shift(1200)])
 const net=u=>offline?Promise.reject(Error('offline')):source(u)
 const s=await list(net);pair(s);offline=true
 assert.deepEqual(await list(net),s)
 assert.deepEqual(await list(net,url.replace(':1:3',':1:4')),[])
 for(const x of s)assert.equal((await read(net,x)).length,r.length)
})
