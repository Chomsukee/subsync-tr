import {sample,run} from './bench.mjs'
import {solve,applyWarp} from './align.mjs'
import assert from 'node:assert/strict'
const stats={}
function suite(name,data,reference,expect){
 const t=performance.now()
 const result=solve(data.rows,reference,{expired:()=>performance.now()-t>=320})
 const s=stats[name]??={cases:0,correct:0,abstain:0,wrong:0,maxMs:0,maxError:0}
 s.cases++
 s.maxMs=Math.max(s.maxMs,Math.round(performance.now()-t))
 if(!result){if(expect)s.abstain++;else s.correct++;return}
 const replay=applyWarp(data.rows,result.kind)
 assert.deepEqual(result.rows,replay)
 const error=Math.max(...replay.map((r,i)=>Math.abs(r.a-data.ref[i].a)))
 s.maxError=Math.max(s.maxError,error)
 if(!expect||error>450){console.log('bad',name,s.cases,error);s.wrong++}
 else s.correct++
}
for(let i=0;i<24;i++){
 const n=1200+24*i,seed=273+i*37
 const rate=[.99932,1.00042,1.001,1000/1001,1.00081,.99984][i%6]
 const change=k=>[0,1700,-800,1500,-1250,2300,0,2900,-600,900][Math.floor(k*10/n)]
 const data=sample(n,seed,rate,change)
 suite('ten segments',data,data.ref,true)
 const noisy=data.ref.filter((r,k)=>k%17!==2).map((r,k)=>({...r,a:r.a+(k*193%121-60)}))
 suite('ten segments + missing + jitter',data,noisy,true)
 suite('unrelated',data,sample(n,seed+100).ref,false)
 const intact=sample(n,seed)
 suite('already aligned',intact,intact.ref,false)
 const drift=sample(n,seed,rate,()=>16500)
 suite('drift + offset',drift,drift.ref,true)
}
console.table(stats)
for(const n of [2500,4000,5000]){
 const result=await run(sample(n,451+n,1.00034,i=>[0,1600,-1100,1000][Math.floor(i*4/n)]))
 console.log(n,result)
 assert.equal(result.count,n)
}
assert.ok(Object.values(stats).every(s=>!s.wrong))
