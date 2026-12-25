import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

test('local server returns the community manifest', {timeout:8000}, async()=>{
 const p=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0'}})
 try{
  const [chunk]=await Promise.race([once(p.stdout,'data'),once(p,'exit').then(()=>{throw Error('Startup failed')})])
  const url=String(chunk).trim()
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/manifest\.json$/)
  const r=await fetch(url)
  assert.equal(r.status,200)
  const manifest=await r.json()
  assert.equal(manifest.id,'org.subsync.tr.community')
  assert.deepEqual(manifest.resources,['subtitles'])
  assert.equal((await fetch(url,{method:'POST'})).status,405)
 }finally{p.kill()}
})