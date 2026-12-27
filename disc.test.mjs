import {handle,discSegments,discCut} from './worker.mjs'
import {parse,render} from './timing.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const rows=Array.from({length:720},(_,i)=>{
 const a=16000+i*6100+(i*i*143)%1687
 return {a,b:a+1100,body:'Test '+i}
})
const timed=fn=>rows.map((r,i)=>({...r,a:r.a+fn(i),b:r.b+fn(i)}))
const shifted=n=>timed(()=>n)
const multi=timed(i=>i<240?0:i<480?1800:-900)
const tr=['tur','Example.WEB-DL',rows]
const bd=['eng','Example.1080p.BluRay',shifted(1100)]
const uhd=['eng','Example.2160p.UHD.BluRay',shifted(2500)]
const hash='123456789abcdeff'
function provider(files,more=[]){
 const log=[]
 const net=async u=>{
  log.push(u.pathname)
  if(u.pathname.endsWith('.json')){
   const hashed=u.pathname.includes('videoHash=')
   const list=hashed?more:files
   return Response.json({subtitles:u.hostname.startsWith('tr-')?[]:list.map(([lang,filename,,extra],i)=>({lang,filename,...extra,url:'https://subs5.strem.io/'+(hashed?100+i:i)+'.srt'}))})
  }
  const idx=parseInt(u.pathname.slice(1))
  return new Response(render((idx>=100?more[idx-100]:files[idx])[2]))
 }
 net.log=log
 return net
}
const list=async(net,file='Movie.BluRay',fn=handle)=>(await(await fn(new Request('https://example.org/subtitles/movie/tt1234567/filename='+file+'.json'),net)).json()).subtitles
const read=async(net,s)=>parse(await(await handle(new Request(s[2].url),net)).text())
test('UHD and 1080p prefer different disc references without changing old slots',async()=>{
 for(const [file,d] of [['Movie.2160p.UHD.BluRay',2500],['Movie.1080p.BluRay',1100]]){
  const net=provider([tr,bd,uhd]),s=await list(net,file)
  assert.deepEqual(s.slice(0,2).map(x=>x.label.split(' ').at(-1)),['Ana','Alternatif'])
  assert.equal(parse(await(await handle(new Request(s[0].url),net)).text())[200].a,rows[200].a)
  assert.equal((await read(net,s))[200].a,rows[200].a+d)
 }
})
test('only hash lookup finds Turkish disc and pinned request survives a cold start',async()=>{
 const extra=[['tur','Movie.1080p.BluRay',shifted(1700),{videoHash:hash}]]
 const net=provider([tr],extra)
 const s=await list(net,'Movie.BluRay&videoHash='+hash+'&videoSize=5550000000')
 assert.ok(net.log.some(x=>x.includes('videoHash='+hash+'&videoSize=5550000000')))
 const fresh=provider([tr],extra)
 const response=await handle(new Request(s[0].url),fresh)
 assert.equal(response.status,200)
 assert.equal(parse(await response.text())[200].a,rows[200].a+1700)
 assert.ok(fresh.log.some(path=>path.includes('videoHash='+hash)))
})
test('invalid identifiers are not sent to provider',async()=>{
 const net=provider([tr]);await list(net,'Movie&videoHash=invalid')
 assert.ok(!net.log.some(x=>x.includes('videoHash=')))
})
test('file size is supporting evidence',async()=>{
 const net=provider([tr,[...bd,{videoSize:42000}],[...uhd,{videoSize:81000}]])
 const s=await list(net,'Movie.BluRay&videoSize=81000')
 assert.equal((await read(net,s))[100].a,rows[100].a+2500)
})
test('reject conflicting editions and forced tracks',async()=>{
 for(const name of ['Ultimate.Cut','Directors.Cut','Special.Edition','Signs.Only','Forced']){
  assert.equal((await list(provider([tr,['eng','Movie.BluRay.'+name,shifted(1550)]]))).length,2)
 }
 assert.equal(discCut("Director's Cut"),discCut('Director.Cut'))
})
test('two persistent offsets survive a fresh track request',async()=>{
 const files=[tr,['eng','Movie.BluRay',multi]]
 assert.ok(discSegments(rows,multi))
 const s=await list(provider(files))
 const out=await read(provider(files),s)
 for(const i of [0,239,240,479,480,719])assert.equal(out[i].a,multi[i].a)
})
test('ambiguous boundaries and isolated bad cues cannot cause a splice',()=>{
 assert.equal(discSegments(rows,multi.filter((_,i)=>i!==240)),null)
 assert.equal(discSegments(rows,timed(i=>i===240?1100:0)),null)
})
test('two copies of the main timing do not invent a disc option',async()=>{
 assert.equal((await list(provider([tr,['eng','Movie.BluRay',rows],['eng','Movie.REMUX',rows]]))).length,2)
})