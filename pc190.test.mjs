import test from 'node:test'
import assert from 'node:assert/strict'
import {retryDelay,opening,allowedPro,full,clean,selectPro} from './pro.mjs'
import {family,part} from './edition.mjs'
import {handle} from './worker.mjs'
import {render,parse} from './timing.mjs'
function sample(seed,count=600){
 let a=165000
 return Array.from({length:count},(_,i)=>{
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  a+=2600+seed%9200
  return {a,b:a+1600,body:'Bu bir Türkçe örnektir '+i}
 })
}
const moved=(rows,fn)=>rows.map((r,i)=>({...r,a:r.a+fn(i),b:r.b+fn(i)}))
for(let k=1;k<=100;k++){
 const rows=sample(k)
 const lag=(k%2?-1:1)*k*1200
 test('opening shift '+lag,()=>{
  const dst=moved(rows,i=>lag+(i%5-2)*12)
  const fit=opening(rows,dst)
  assert.equal(fit.shift,lag)
  assert.ok(fit.min>.99)
 })
 test('reject split timeline '+k,()=>assert.equal(opening(rows,moved(rows,i=>i<300?lag:lag+7500)),undefined))
 test('reject unrelated '+k,()=>assert.equal(opening(rows,sample(k+600)),undefined))
 test('detect forced and sparse '+k,()=>{
  assert.ok(full(rows))
  assert.ok(!full(rows.filter((_,i)=>i%20===0)))
  assert.ok(!full(rows.map(x=>({...x,body:'These are English lines.'}))))
 })
 test('header removal '+k,()=>{
  const v='WEBVTT\n\nheader\n00:00:01.000 --> 00:00:06.000\n&gt;OpenSubtitles v3+ v0.0.4\n\n'+render(rows).slice(8)
  assert.deepEqual(clean(v),rows)
  assert.equal(clean(v.replace('v0.0.4','error getting sub')).length,0)
 })
}
test('PRO URL boundary',()=>{
 for(const u of ['http://opensubtitles.stremio.homes/sub.vtt/','https://bad.test/sub.vtt/','https://opensubtitles.stremio.homes.example.com/sub.vtt/','https://a@opensubtitles.stremio.homes/sub.vtt/','https://opensubtitles.stremio.homes/sub.vtt/x'])assert.ok(!allowedPro(u))
 assert.ok(allowedPro('https://opensubtitles.stremio.homes/sub.vtt/?id=1'))
})
test('release aliases and sequels',()=>{
 assert.equal(part('Example.1991.Part02.srt'),2)
 assert.equal(part('The.Godfather.Part.III.1990.Coda'),0)
 assert.equal(part('Movie.Part.2.1998'),0)
 for(const name of ['Movie.1991.EE.1080p','Movie.Ext.Edt','ExD'])assert.equal(family(name),'extended')
 assert.equal(family('Movie.Specia.Ed.'),'specialedition')
})
const prefix='https://opensubtitles.stremio.homes/sub.vtt/?id='
function provider(changed=false){
 return async u=>{
  if(u.host==='v3-cinemeta.strem.io')return Response.json({meta:{runtime:'77 min'}})
  if(u.host==='opensubtitlesv3-pro.dexter21767.com'){
   const cfg=JSON.parse(atob(u.pathname.split('/')[1]))
   assert.deepEqual(Object.keys(cfg),['langs','source','aiTranslated','autoAdjustment'])
   return Response.json({subtitles:['Extended','Theatrical','Theatrical.Forced','Theatrical','Theatrical'].map((title,i)=>({
    lang:'tur',title:'Movie.1991.'+title,sub_id:i+1,ai_translated:i===3,url:prefix+i
   }))})
  }
  if(u.host==='opensubtitles.stremio.homes')return new Response(render(sample(changed?100:10)))
  return Response.json({subtitles:[]})
 }
}
test('direct PRO download rechecks content on a cold worker',async()=>{
 const request=new Request('https://example.org/subtitles/movie/tt1234567/filename=Movie.1991.Theatrical.BluRay.mkv.json')
 const {subtitles}=await(await handle(request,provider())).json()
 assert.equal(subtitles.length,1)
 assert.ok(subtitles[0].url.includes('/pro/tt1234567/2/'))
 const pinned=new Request(subtitles[0].url)
 const r=await handle(pinned,provider())
 assert.equal(r.status,200)
 assert.equal(parse(await r.text()).length,600)
 assert.equal((await handle(pinned,provider(true))).status,409)
})
test('PRO accepts only an expected redirect for the same movie',async()=>{
 for(const kind of ['valid','host','movie']){
  let count=0
  const net=async u=>{
   if(u.host==='opensubtitlesv3-pro.dexter21767.com'){
    const path=u.pathname.slice(u.pathname.indexOf('/subtitles/'))
    return Response.redirect('https://'+(kind==='host'?'bad.example':'opensubtitles.stremio.homes')+'/tr/config'+(kind==='movie'?path.replace('1234567','1234568'):path),302)
   }
   count++
   if(u.pathname.endsWith('.json'))return Response.json({subtitles:[{lang:'tur',url:prefix+1,title:'Movie.1991.Extended',sub_id:1}]})
   return new Response(render(sample(10)))
  }
  const res=await selectPro(net,'tt1234567',new URLSearchParams(),'extended',0)
  assert.equal(res.length,kind==='valid'?1:0)
  assert.equal(count,kind==='valid'?2:0)
 }
})
test('rate limit postpones subsequent requests',async()=>{
 let calls=0
 const net=async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'10'}})}
 for(const id of ['tt1234567','tt1234568'])await selectPro(net,id,new URLSearchParams(),'finalcut',0)
 assert.equal(calls,1)
})
test('cooldown accepts seconds and HTTP dates',()=>{
 const now=Date.UTC(2026,0,1)
 assert.equal(retryDelay('6',now),6000)
 assert.equal(retryDelay(new Date(now+10000).toUTCString(),now),10000)
 assert.equal(retryDelay('invalid',now),8000)
})
test('a verified original does not trigger needless downloads',async()=>{
 const base=provider()
 const seen=[]
 const net=async u=>{seen.push(u.hostname);return base(u)}
 const run=()=>selectPro(net,'tt1234567',new URLSearchParams(),'theatrical',77)
 const [x,y]=await Promise.all([run(),run()])
 assert.ok(x.length&&y.length)
 assert.equal(seen.length,2)
})
test('bad first file falls through to a complete track',async()=>{
 const net=async u=>u.hostname==='opensubtitles.stremio.homes'?
  new Response(u.search.endsWith('7')?'error getting sub':render(sample(5))):
  Response.json({subtitles:[7,8].map(n=>({lang:'tur',sub_id:n,title:'Film.2001.Final.Cut.'+n,url:prefix+n}))})
 const a=await selectPro(net,'tt1234567',new URLSearchParams(),'finalcut',0)
 assert.equal(a[0].sub,'8')
})
test('outage is isolated',async()=>{
 const result=await selectPro(async()=>{throw Error('offline')},'tt1234567',new URLSearchParams(),'finalcut',0)
 assert.deepEqual(result,[])
})
