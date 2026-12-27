import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogue,gest,replay,rescue} from './catalogue.mjs'
import {timelineChoice,fileKey} from './evidence.mjs'
import {render} from './timing.mjs'
import {groupOf} from './quality.mjs'
const rows=Array.from({length:600},(_,i)=>({a:5000+i*4900,b:7600+i*4900,body:'Bu bir Türkçe deneme '+i}))
test('series fallback uses provider series path and remains readable after cold start',async()=>{
 const net=async u=>{
  if(u.host==='api.thesubtitledb.org')return Response.json({subtitles:{items:[]}})
  if(u.host==='opensubtitles.stremio.homes')return new Response(render(rows))
  if(!u.pathname.endsWith('/subtitles/series/tt1234569:2:4.json'))throw Error('wrong path')
  return Response.json({subtitles:[{lang:'tur',title:'Example.S02E04.720p.WEB',sub_id:123,url:'https://opensubtitles.stremio.homes/sub.vtt/?id=123'}]})
 }
 net.pc193=true
 const x=await rescue(net,'tt1234569:2:4','Example.S02E04',0,Date.now()+5000)
 assert.equal(x.key,'p123')
 assert.equal((await replay(async u=>net(u),'tt1234569:2:4',x.key)).length,600)
})
test('shared catalog request and retry-after',async()=>{
 let n=0
 const net=async u=>{n++;return new Response('',{status:429,headers:{'retry-after':'8'}})}
 await Promise.all([catalogue(net,'tt1234567'),catalogue(net,'tt1234567')])
 await catalogue(net,'tt1234568')
 assert.equal(n,1)
})
test('Gestdown reference checks episode and completion',async()=>{
 const net=async u=>{
  if(u.host==='v3-cinemeta.strem.io')return Response.json({meta:{tvdb_id:123}})
  if(u.pathname.startsWith('/shows/'))return Response.json({shows:[{tvDbId:123,id:'abc123'}]})
  if(u.pathname.includes('/download/'))return new Response(render(rows))
  return Response.json({episode:{season:2,number:4},matchingSubtitles:[{completed:true,language:'English',subtitleId:'123abc'}]})
 }
 assert.equal((await gest(net,'tt1234569:2:4')).rows.length,600)
 assert.equal(await gest(net,'tt1234569:2:6'),undefined)
})
test('WEB clocks are separated and a verified hash takes precedence',async()=>{
 const a={rows,info:'Movie WEB',fps:24000,score:0}
 const b={rows:rows.map(r=>({...r,a:r.a+1500})),info:'Movie WEB',fps:23976,score:45}
 const ref={...a,info:'Movie.2160p.WEB'}
 assert.equal(timelineChoice([b,a],[ref],'Movie.2160p.WEB'),a)
 assert.ok(!timelineChoice([{...b,score:100},a],[ref],'Movie.2160p.WEB'))
 assert.ok(!timelineChoice([a,b],[ref,{...b,info:ref.info}],'Movie.2160p.WEB'))
 assert.notEqual(await fileKey('edition A'),await fileKey('edition B'))
 assert.equal(groupOf('Movie.2160p-[YTS.GG - YTS.BZ].mkv'),'yts')
})
