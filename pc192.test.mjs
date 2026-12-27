import test from 'node:test'
import assert from 'node:assert/strict'
import {quality,groupMatch,groupOf,validProfile} from './quality.mjs'
import {rank,lookup,order} from './providers.mjs'
import {selectPro} from './pro.mjs'
import {render} from './timing.mjs'
const hash='abcd1234ef567890'
const q=new URLSearchParams({videoHash:hash,videoSize:'555'})
test('hash evidence only on the requested lookup and consistent size',async()=>{
 for(const key of ['videoHash','moviehash','movieHash'])assert.equal(rank({[key]:hash.toUpperCase()},q),100)
 assert.equal(rank({m:'h'},q),0)
 assert.equal(rank({m:'h'},q,true),100)
 for(const v of [{m:'i'},{m:'h',videoSize:556},{m:'h',moviehash:'deadbeefdeadbeef'}])assert.equal(rank(v,q,true),0)
 const net=async()=>Response.json({subtitles:[{url:'https://subs5.strem.io/1.srt',lang:'tur',m:'h',filename:'Film.Extended.1080p.mkv'}]})
 for(const name of ['Extended','Theatrical']){
  const result=await lookup('movie','tt1234567',q+'&filename=Film.'+name+'.mkv',net)
  assert.equal((await result.hashed())[0]?.score,name==='Extended'?100:undefined)
 }
})
test('verified memory requires all tokens, group and pin',()=>{
 const row={pin:'p',release_group:'group',required_tokens:['dovi','uhd','bluray','mkv'],rate:1,shift_ms:40}
 const file='Film.UHD.Blu-Ray.DoVi-GROUP.mkv'
 assert.deepEqual(validProfile(row,file,'p'),{fix:{scale:1,shift:40}})
 assert.ok(!validProfile(row,file,'q'))
 for(const token of ['UHD','DoVi','GROUP','Blu-Ray'])assert.ok(!validProfile(row,file.replace(token,'other'),'p'))
 assert.ok(!validProfile({...row,rate:2},file,'p'))
})
test('release groups outrank superficial resolution; suffixes are not groups',()=>{
 for(const s of ['WEB-DL','Blu-Ray','DTS-HD','WEB-Rip'])assert.equal(groupOf(s),'')
 const name='Film.1080p.BluRay-FraMeSToR.mkv'
 const a={info:'Film.2160p.FRAMESTOR',score:0,fmt:'BluRay'},b={info:'Film.1080p.OTHER',score:0,fmt:'BluRay'}
 assert.ok(groupMatch(name,a))
 assert.equal(order([b,a],'movie',name)[0],a)
})
const rows=Array.from({length:600},(_,i)=>({a:10000+i*7000,b:12500+i*7000,body:'Bu bir Türkçe örnek '+i}))
const bad=rows.map(r=>({...r,body:'Bu bir uzun tekrar örneğidir.'}))
test('encoding, duplicates, overlaps and reading speed lower quality',()=>{
 assert.equal(quality(rows),1)
 assert.ok(quality(rows.map((r,i)=>({...r,body:'This is the line '+i})))<.6)
 assert.equal(groupOf('Example.1080p-[YTS.AG].mkv'),'yts')
 for(const other of [bad,rows.map(r=>({...r,b:r.a+200})),rows.map(r=>({...r,b:r.a+9000})),rows.map(r=>({...r,body:r.body+'�'}))])assert.ok(quality(other)<quality(rows))
})
test('uncertain PRO candidate loses to cleaner translation and download count stays bounded',async()=>{
 let downloads=0
 const net=async u=>{
  if(u.hostname==='opensubtitles.stremio.homes'){
   downloads++
   return new Response(render(u.search.endsWith('1')?bad:rows))
  }
  return Response.json({subtitles:[1,2,3].map(n=>({lang:'tur',sub_id:n,title:'Film.BluRay.'+n,url:'https://opensubtitles.stremio.homes/sub.vtt/?id='+n}))})
 }
 const out=await selectPro(net,'tt1234567',new URLSearchParams(),' ',0)
 assert.equal(out.length,0)
 const result=await selectPro(net,'tt1234567',new URLSearchParams(),'',0)
 assert.equal(result[0].sub,'2')
 assert.equal(downloads,2)
 assert.equal(result.length,1)
})
