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
test('1.4.2',async()=>assert.equal((await(await call('/manifest.json')).json()).version,'1.4.2'))
test('BluRay single reference works as a separate pinned timeline',async()=>{
 const net=mock(tr,ref),s=await list(net)
 assert.equal(s.length,3);assert.match(s[2].label,/BluRay/);assert.equal(s[0].lang,'tur');assert.match(s[1].label,/Alternatif/)
 assert.equal((await read(net,s[0]))[300].a,r[300].a)
 assert.equal((await read(net,s[2]))[300].a,r[300].a+2300)
})
test('different FPS disc offered alongside exact WEB',async()=>{
 const net=mock(['tur','Movie.WEB-DL',r,24000],['tur','Other.Blu-ray',shift(-1700),23976])
 const s=await list(net,url.replace('BluRay','WEB-DL'))
 assert.match(s[1].label,/Alternatif/);assert.equal((await read(net,s[2]))[30].a,r[30].a-1700)
})
test('single source returns two slots',async()=>assert.equal((await list(mock(tr))).length,2))
test('mirrors cannot force automatic change',async()=>{
 const net=mock(tr,ref,ref);const s=await list(net)
 assert.equal((await read(net,s[0]))[300].a,r[300].a)
})
test('series step confirmed by distinct tracks',async()=>{
 const net=mock(tr,['eng','V1.BluRay',shift(2100,290)],['eng','V2.BluRay',shift(2120,290).filter((_,i)=>i%9)])
 const s=await list(net),rows=await read(net,s[0])
 assert.equal(rows[289].a,r[289].a);assert.ok(Math.abs(rows[290].a-r[290].a-2100)<30)
 assert.match(s.at(-1).label,/Alternatif/)
})
test('conflicting changes remain untouched',async()=>{
 const net=mock(tr,ref,['eng','V2.BluRay',shift(-2120)])
 assert.equal((await read(net,(await list(net))[0]))[300].a,r[300].a)
})
test('corrected WEB keeps a separate disc option',async()=>{
 const net=mock(tr,ref,['eng','Movie.WEB-DL.mkv',shift(-1500)])
 const s=await list(net,url.replace('BluRay','WEB-DL'))
 assert.equal(s.length,3);assert.equal(new Set(s.map(x=>x.url )).size,3)
})
test('readability cleanup',()=>{
 const c=readable([{a:10,b:1100,body:'www.opensubtitles.org'},{a:1200,b:3300,body:'ÅŸimdi'},{a:3000,b:5000,body:'Merhaba'}])
 assert.equal(c.length,2);assert.equal(c[0].body,'şimdi');assert.ok(c[0].b<c[1].a)
})
test('release tags',()=>{for(const s of ['BluRay','Blu-Ray','blueray','HYBRID.REMUX','BDRip'])assert.equal(format(s),'BluRay');assert.equal(format('WEB-DL.REMUX'),'WEB')})
