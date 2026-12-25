import {regional} from './worker.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

const rows=Array.from({length:768},(_,i)=>{
 const a=5000+i*4700+(i*i*73)%1193
 return {a,b:a+1100,body:'Example'}
})
function timeline(offset){
 return rows.map((r,i)=>({...r,a:r.a+offset(i),b:r.b+offset(i)}))
}
test('alternating early and late sections gain matches without reordering',()=>{
 const ref=timeline(i=>[0,-800,900,0][Math.floor(i/192)])
 const result=regional(rows,ref)
 assert.match(result.kind,/^zones/)
 assert.ok(result.hits>result.baseline)
 for(const i of [50,260,430,720])assert.equal(result.rows[i].a,ref[i].a)
 assert.ok(result.rows.every((r,i)=>r.b-r.a===1100&&(!i||r.a>result.rows[i-1].a)))
})
test('clean or too short tracks stay untouched',()=>{
 assert.equal(regional(rows,rows).kind,'original')
 assert.equal(regional(rows.slice(0,180),rows),null)
})
test('a correction suggested only by training cues is discarded',()=>{
 const ref=timeline(i=>i%2?0:(i<384?800:-900))
 const result=regional(rows,ref)
 assert.ok(!result||result.kind==='original')
})
