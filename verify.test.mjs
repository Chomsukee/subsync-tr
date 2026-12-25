import test from 'node:test'
import assert from 'node:assert/strict'
import {shiftedCopy,verifyFix,consensusFit} from './worker.mjs'
const rows=Array.from({length:720},(_,i)=>{
 const a=3000+i*6200+(i*i*93)%1889
 return {a,b:a+1000}
})
const moved=(shift,scale=1)=>rows.map(({a})=>({a:Math.round(a*scale+shift)}))
const proposal={scale:1,shift:1800,score:1}
test('offset copies cast a single vote',()=>{
 const ref=shift=>({ref:{rows:moved(shift),compatible:true,weight:1},f:{...proposal,shift}})
 assert.equal(shiftedCopy(rows,moved(9000)),true)
 assert.equal(consensusFit([ref(1800),ref(1910),ref(5000)],rows.at(-1).a),null)
})
test('two copies alone cannot approve a shift',()=>{
 const evidence=[1800,2020].map(shift=>({ref:{rows:moved(shift),compatible:true},f:{...proposal,shift}}))
 assert.equal(consensusFit(evidence,rows.at(-1).a),null)
})
test('no gain leaves the original unchanged',()=>{
 assert.equal(verifyFix(rows,rows,{shift:0,scale:1}),false)
 assert.equal(verifyFix(rows,rows,proposal),false)
})
test('independent windows support offset and speed',()=>{
 for(const scale of [1,1000/1001,25/24])assert.ok(verifyFix(rows,moved(1800,scale),{...proposal,scale}))
})
test('a worse final third vetoes a global improvement',()=>{
 const ref=moved(1800).map((r,i)=>i>=480?rows[i]:r)
 assert.equal(verifyFix(rows,ref,proposal),false)
})
test('a perfect training match cannot hide broken validation windows',()=>{
 const ref=moved(1800).map((r,i)=>Math.min(11,Math.floor(12*(rows[i].a-rows[0].a)/(rows.at(-1).a-rows[0].a)))%2?rows[i]:r)
 assert.equal(verifyFix(rows,ref,proposal),false)
})
test('insufficient evidence cannot trigger retiming',()=>assert.equal(verifyFix(rows.slice(0,65),moved(1800),proposal),false))
test('both sides of an offset change must pass',()=>{
 const step={at:rows[360].a,delta:1800,shift:0,scale:1}
 const ref=moved(1800).map((r,i)=>i<360?rows[i]:r)
 assert.ok(verifyFix(rows,ref,step))
 assert.equal(verifyFix(rows,ref,{...step,delta:4100}),false)
})
