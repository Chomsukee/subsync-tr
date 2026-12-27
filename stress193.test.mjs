import test from 'node:test'
import assert from 'node:assert/strict'
import {dialogueEnd,tailOK} from './evidence.mjs'
import {screenTracks,rank} from './providers.mjs'
import {applyClock} from './clock.mjs'
import {render,fit} from './timing.mjs'
import {handle} from './worker.mjs'
import {sample} from './bench.mjs'
import {catalogue,replay,gest} from './catalogue.mjs'
const rows=Array.from({length:530},(_,i)=>({a:12000+4800*i,b:14500+4800*i,body:'Bu bir örnek cümle '+i}))
for(let i=0;i<10;i++)test('case '+(165+i)+' isolated credit and real post-credit scene '+i,()=>{
 const body=['Çeviri: örnek','Çevirmen: isim','Subtitles by team','Translated by team','Altyazı: isim'][i%5]
 const end=dialogueEnd(rows),note={a:end+280000+i*9000,b:end+290000+i*9000,body}
 const scene={...note,body:'Beni burada bekle.'}
 const x={rows:[...rows,note]}
 const refs=[0,60,170].map(d=>({rows:rows.map(r=>({...r,a:r.a+d}))}))
 assert.ok(screenTracks([x,...refs]).includes(x))
 assert.equal(dialogueEnd(x.rows),end)
 assert.equal(dialogueEnd([...rows,note,scene]),scene.a)
 assert.equal(x.rows.length,531)
})
const tr={id:1234567,language:'tr',release_name:'Film.2023.WEB',format:'srt',duration_s:2560,cues:530}
for(let i=0;i<10;i++)test('case '+(175+i)+' network '+['failure','429','timeout','empty','bad JSON','foreign','forced','AI','redirect','wrong episode'][i],async()=>{
 const net=async u=>{
  if(u.host==='files.thesubtitledb.org')return new Response(render(rows))
  if(u.host==='api.thesubtitledb.org'){
   if(u.pathname.startsWith('/get/'))return Response.redirect(i===8?'https://example.com/bad':'https://files.thesubtitledb.org/test',302)
   const x={...tr}
   if(i===5)x.language='en'
   if(i===6)x.release_name+=' forced'
   if(i===7)x.ai=true
   if(i===9)x.release_name='Example.S02E05'
   return Response.json({subtitles:{items:[x]}})
  }
  if(i===0)throw Error('offline')
  if(i===1)return new Response('',{status:429})
  if(i===2)throw new DOMException('timeout','TimeoutError')
  if(i===4)return new Response('not JSON')
  return Response.json({subtitles:[]})
 }
 net.pc193=true
 const req=new Request('https://example.org/subtitles/'+(i===9?'series/tt1234569:2:4':'movie/tt1234567')+'.json')
 const {subtitles}=await(await handle(req,net)).json()
 assert.equal(subtitles.length,i<5?1:0)
 if(i<5){
  const response=await handle(new Request(subtitles[0].url),net)
  assert.equal(response.status,200)
  assert.ok((await response.text()).startsWith('WEBVTT'))
 }
})
for(let i=0;i<5;i++)test('case '+(185+i)+' incomplete file hints '+i,()=>{
 const hash='aaaaaaaaaaaaaaaa'
 const q=new URLSearchParams(['','filename=Movie.mkv','videoHash=invalid','videoHash='+hash,'videoHash='+hash+'&videoSize=333'][i])
 assert.equal(rank({m:'h',videoSize:555},q,true),i===3?100:0)
})
for(let i=0;i<10;i++)test('case '+(190+i)+' FPS and end veto '+i,()=>{
 const data=sample(720,700+i,i%2?1000/1001:1001/1000,()=>6000+i*10)
 const f=fit(data.rows,data.ref)
 assert.ok(f&&Math.abs(f.shift-6000-i*10)<100)
 const late=data.ref.map((x,k)=>k<560?x:{...x,a:x.a+1900})
 assert.equal(tailOK(data.ref,late,data.ref),false)
 const mode='clock'+(i%2?'s':'j')+'41'.repeat(6+i)
 assert.equal(applyClock(rows,mode).at(-1).a,rows.at(-1).a+100)
})
