import test from 'node:test'
import assert from 'node:assert/strict'
import {handle} from './worker.mjs'
import {fit,render,parse} from './timing.mjs'
import {gzipSync} from 'node:zlib'
const video='Test.Movie.2024.1080p.WEB-DL.mkv'
const tr={lang:'tur',url:'https://opensubtitles-v3.strem.io/test.srt'}
const other={lang:'tr',url:'https://tr-altyazi.altyazi.workers.dev/second.srt'}
const en={lang:'eng',filename:video,url:'https://opensubtitles-v3.strem.io/ref.srt'}
const movie='/subtitles/movie/tt0133093/filename='+video+'.json'
const series='/subtitles/series/tt1234567%3A2%3A3.json'
const call=(path,net)=>handle(new Request(new URL(path,'https://example.org')),net)
let t=7200
const rows=Array.from({length:135},(_,i)=>{
 t+=1500+((i*1373+i*i*71)%5203)
 return {a:t,b:t+1200,body:'Çığ düşüyor '+i}
})
function mock({os=[tr,en],second=[],shift=2600,scale=1,broken=false}={}){
 return async u=>{
 if(u.pathname.endsWith('.json'))return Response.json({subtitles:u.host.startsWith('tr-')?second:os})
 if(u.pathname==='/ref.srt')return new Response(render(rows,{shift,scale}))
 if(u.pathname==='/test.srt'&&broken)return new Response('error',{status:503})
 return new Response(gzipSync(render(rows)))
 }
}
async function pick(net,path=movie){
 const {subtitles}=await(await call(path,net)).json()
 assert.equal(subtitles[0].lang,'tur')
 return call(path.replace('/subtitles/','/track/').replace('.json','.vtt'),net)
}
test('manifest',async()=>assert.deepEqual((await(await call('/manifest.json')).json()).resources,['subtitles']))
test('SRT Türkçe ve virgüllü zaman',()=>assert.deepEqual(parse('1\r\n00:00:01,200 --> 00:00:03,000\r\nŞimdi'),[{a:1200,b:3000,body:'Şimdi'}]))
for(const [shift,scale] of [[2600,1],[-1400,1],[750,25/24],[400,1000/1001],[0,1]]){
 test('düzeltme '+shift+' '+scale,async()=>{
 const r=await pick(mock({shift,scale}))
 assert.equal(r.headers.get('x-subsync'),shift?'adjusted':'aligned')
 const result=parse(await r.text())
 assert.equal(result[0].body,rows[0].body)
 assert.ok(Math.abs(result.at(-1).a-rows.at(-1).a*scale-shift)<5)
 })
}
test('dizi, ikinci kaynak, referans yok',async()=>assert.equal(await(await pick(mock({os:[],second:[other]}),series)).text(),render(rows)))
test('bozuk ilk dosya',async()=>assert.equal((await pick(mock({broken:true,second:[other]}))).status,200))
test('tam sürümde zaman değişmez',async()=>assert.equal((await pick(mock({os:[{...tr,filename:video},en]}))).headers.get('x-subsync'),'matched'))
test('Türkçe yok',async()=>assert.deepEqual(await(await call(movie,mock({os:[en]}))).json(),{subtitles:[]}))
test('yanlış bölüm ve yabancı adres',async()=>{
 for(const p of [series,'/subtitles/series/tt1234567.json'])assert.deepEqual(await(await call(p,mock({os:[{...tr,url:'https://localhost/private'}]}))).json(),{subtitles:[]})
})
test('kurgu değişimi',()=>assert.equal(fit(rows,rows.map((r,i)=>({...r,a:r.a+(i>60?8000:0)}))),null))
test('belirsiz tekrarlar',()=>{const periodic=rows.map((r,i)=>({...r,a:i*3000}));assert.equal(fit(periodic,periodic),null)})
import {rank} from './worker.mjs'
test('OpenSubtitles release metadata',()=>{
 const q=new URLSearchParams({filename:'The.Matrix.1999.720p.HDDVD.DTS.x264-ESiR.mkv'})
 assert.equal(rank({subtitleFileName:'The.Matrix.1999.720p.HDDVD.DTS.x264-ESiR.ENG.srt'},q),90)
 assert.equal(rank({movieReleaseName:'720p.HDDVD.DTS.x264-ESiR',releaseGroup:'ESiR'},q),90)
 assert.equal(rank({movieReleaseName:'720p.HDDVD.DTS.x264-OTHER',releaseGroup:'OTHER'},q),0)
})
const third={...tr,url:tr.url.replace('test','third')}
const custom=(os,sets)=>async u=>u.pathname.endsWith('.json')?new Response(JSON.stringify({subtitles:u.host.startsWith('tr-')?[]:os})):new Response(render(sets[u.pathname]||rows))
test('early first, aligned second',async()=>{
 const r=await pick(custom([tr,other,en],{'/test.srt':rows.map(x=>({...x,a:x.a-1800,b:x.b-1800}))}))
 assert.equal(r.headers.get('x-subsync'),'aligned')
 assert.equal(await r.text(),render(rows))
})
test('unmatched reference, choose Turkish consensus',async()=>{
 const r=await pick(custom([tr,other,third],{'/test.srt':rows.map(x=>({...x,a:x.a-1100,b:x.b-1100}))}))
 assert.equal(r.headers.get('x-subsync'),'consensus')
 assert.equal(await r.text(),render(rows))
})
test('skip short forced captions',async()=>{
 const r=await pick(custom([tr,other],{'/test.srt':rows.slice(0,8)}))
 assert.equal(await r.text(),render(rows))
})
test('jitter and early subtitles',()=>{
 const r=fit(rows,rows.map((x,i)=>({...x,a:x.a+820+(i%7-3)*32})))
 assert.ok(r&&Math.abs(r.shift-820)<45)
})
test('conflicting English references cannot move Turkish lines',async()=>{
 const alt={...en,url:en.url.replace('ref','alt')}
 const r=await pick(custom([tr,en,alt],{'/ref.srt':rows.map(x=>({...x,a:x.a+700,b:x.b+700}))}))
 assert.equal(r.headers.get('x-subsync'),'unverified')
 assert.equal(await r.text(),render(rows))
})
test('local cut near end',()=>assert.equal(fit(rows,rows.map((x,i)=>({...x,a:x.a+(i>112?1800:0)}))),null))

test('pinned synced VTT and original VTT, repeated read',async()=>{
 const net=mock()
 const {subtitles:[mpv,raw]}=await(await call(movie,net)).json()
 assert.ok(mpv.url.endsWith('.vtt'))
 const first=await(await call(mpv.url,net)).text()
 assert.match(first,/^WEBVTT/)
 assert.equal(first.split('-->').length-1,rows.length)
 assert.equal(await(await call(mpv.url,mock({shift:-1700}))).text(),first)
 assert.equal(await(await call(raw.url,net)).text(),render(readable(rows)))
 assert.equal((await call(mpv.url,custom([tr],{'/test.srt':rows.slice(1)}))).status,409)
})
test('same file across provider order change',async()=>{
 const sets={'/second.srt':rows.slice(5)}
 const list=await(await call(movie,custom([tr,other],sets))).json()
 const url=list.subtitles[0].url
 assert.equal(await(await call(url,custom([other,tr],sets))).text(),await(await call(url,custom([tr,other],sets))).text())
})
import {order} from './worker.mjs'
const editions=()=>[25000,25000,23976,23976].map((fps,i)=>({fps,fmt:i===3?'BluRay':'WEB',score:0}))
test('UHD movie: do not select 25fps majority',()=>{
 assert.equal(order(editions(),'movie','Film.4320p.Upscale.mkv')[0].fps,23976)
})
test('25fps explicit overrides default',()=>assert.equal(order(editions(),'movie','Film.2160p.25fps.mkv')[0].fps,25000))
test('exact file wins',()=>{
 const e=editions();e[0].score=90
 assert.equal(order(e,'movie','Film.4320p.mkv')[0].fps,25000)
})
test('two matching PAL copies cannot win against UHD BluRay',async()=>{
 const os=[{...tr,fpsMilli:25000},{...third,fpsMilli:25000},{...other,fpsMilli:23976,releaseFormat:'BluRay'}]
 const early=rows.map(r=>({...r,a:Math.round(r.a*960/1001),b:Math.round(r.b*960/1001)}))
 const net=custom(os,{'/test.srt':early,'/third.srt':early})
 const l=await(await call('/subtitles/movie/tt1160419/filename=Movie.4320p.Upscale.mkv.json',net)).json()
 assert.ok(l.subtitles[0].label.endsWith("SubSync TR · Ana"))
 assert.equal(await(await call(l.subtitles[0].url,net)).text(),render(readable(rows)))
})
test('ignore another episode and forced',async()=>{
 const l=await(await call(series,custom([{...tr,episode:4},{...other,subtitleFileName:'Forced.srt'}],{}))).json()
 assert.equal(l.subtitles.length,0)
})
test('different subtitle on same release remains unaffected',async()=>{
 const net=mock({os:[tr]})
 const l=await(await call('/subtitles/movie/tt1234567/filename=Example.UHD.BluRay.DoVi-GROUP.mkv.json',net)).json()
 assert.equal(l.subtitles.length,2)
 assert.equal(await(await call(l.subtitles[0].url,net)).text(),render(readable(rows)))
})
const broad=[
 {...en,filename:'Release.One.WEB-DL.mkv',fpsMilli:24000},
 {...en,filename:'Release.Two.WEB-DL.mkv',fpsMilli:24000,url:en.url.replace('ref','more')}
]
const long=Array.from({length:1200},(_,i)=>({a:10000+i*5200+(i*i*177%2011),b:12500+i*5200+(i*i*177%2011),body:'row '+i}))
function filmNet(shift,other,copy=false){
 const change=(d,x)=>Math.round(x*1000/1001+d)
 const adjust=d=>long.map(r=>({...r,a:change(d,r.a),b:change(d,r.b)}))
 return custom([tr,...broad],{'/test.srt':long,'/ref.srt':adjust(shift),'/more.srt':adjust(other).filter((_,i)=>copy||i%7)})
}
test('automatic speed correction from two independent WEB references',async()=>{
 const net=filmNet(2810,2860)
 const list=await(await call(movie,net)).json()
 assert.equal(list.subtitles.length,2)
 const first=await call(list.subtitles[0].url,net)
 assert.equal(first.headers.get('x-subsync'),'adjusted')
 const data=parse(await first.text())
 assert.ok(Math.abs(data.at(-1).a-(long.at(-1).a/1.001+2810))<60)
 assert.equal(await(await call(list.subtitles[1].url,net)).text(),render(long))
})
test('mixed releases or identical copies cannot decide playback rate',async()=>{
 for(const net of [filmNet(2810,-1500),filmNet(2810,2810,true)]){
 const out=await pick(net)
 assert.equal(await out.text(),render(long))
 }
})
test('foreign cut cannot corroborate a shift',async()=>{
 const net=filmNet(2810,2860)
 const res=await pick(net,'/subtitles/movie/tt5555555/filename=Movie.Extended.WEB-DL.mkv.json')
 assert.equal(await res.text(),render(long))
})
import {wrap,readable} from './timing.mjs'
test('keep speakers distinct, preserve short sentence',()=>{
 assert.equal(wrap('- Merhaba!\n- Selam!'),'- Merhaba!\n- Selam!')
 assert.equal(wrap('Tamam,\nhemen geliyorum.'),'Tamam, hemen geliyorum.')
})
test('balanced lines preserve words and punctuation',()=>{
 const s='Yarın sabah erkenden yola çıkarsak, öğlene kadar oraya varırız.'
 const lines=wrap(s).split('\n')
 assert.equal(lines.length,2)
 assert.equal(lines.join(' '),s)
 assert.ok(lines[0].endsWith(','))
 assert.ok(lines.every(l=>l.length<=42))
})
test('extend a flash only into free space',()=>{
 const input=[{a:300,b:800,body:'Selam'},{a:4000,b:4700,body:'Şimdi git.'},{a:4900,b:5200,body:'Dur.'}]
 const out=readable(input)
 assert.deepEqual(out.map(x=>x.a),[300,4000,4900])
 assert.deepEqual(out.map(x=>x.b),[1750,4815,5200])
 assert.equal(input[0].b,800)
})
test('never add overlap, preserve source end if next line is too close',()=>{
 for(const scale of [1,1000/1001,25/24]){
 const original=parse(render(long,{shift:2810,scale}))
 const processed=readable(long,{shift:2810,scale})
 assert.ok(processed.every((x,i)=>x.a===original[i].a&&x.b>=original[i].b&&x.b-original[i].b<=1250&&(!processed[i+1]||x.b<processed[i+1].a)))
 }
 const o=readable([{a:10,b:800,body:'Bir'},{a:810,b:900,body:'İki'}])
 assert.equal(o[0].b,800)
})
