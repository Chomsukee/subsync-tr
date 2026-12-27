import {solve,applyWarp} from './align.mjs'
import {sample} from './bench.mjs'
import assert from 'node:assert/strict'
const stats={}
function check(group,data,ref,negative=false,partial=false){
 const s=stats[group]??={cases:0,declined:0,accepted:0,over450:0,cues:0,max:0}
 s.cases++
 const p=solve(data.rows,ref,{partial})
 if(!p){s.declined++;return}
 assert.ok(!negative)
 assert.deepEqual(p.rows,applyWarp(data.rows,p.kind))
 s.accepted++
 s.cues+=p.rows.length
 const errors=p.rows.map((r,i)=>Math.abs(r.a-data.ref[i].a))
 s.max=Math.max(s.max,...errors)
 s.over450+=errors.filter(e=>e>450).length
}
for(let i=0;i<24;i++){
 const n=1200+24*i
 const data=sample(n,273+i*37,[.99932,1.00042,1.001,1000/1001,1.00081,.99984][i%6],k=>[0,1700,-800,1500,-1250,2300,0,2900,-600,900][Math.floor(k*10/n)])
 const ref=data.ref.filter((r,k)=>k%17!==2).map((r,k)=>({...r,a:r.a+(k*193%121-60)}))
 if(!solve(data.rows,ref))check('secondary',data,ref,false,true)
}
for(let i=0;i<32;i++){
 const n=900+51*i,seed=9001+53*i
 const rate=1+(i%2?1:-1)*(.00031+i*.000021)
 const data=sample(n,seed,rate,k=>[0,1750,320,-1220,840,-550,2100,500][Math.floor(k*8/n)])
 const jitter=data.ref.map((r,k)=>({...r,a:r.a+((k*79+seed)%151-75)}))
 check('variable jitter',data,jitter)
 check('four missing per 101',data,jitter.filter((r,k)=>k%101>=4))
 check('other timeline',data,sample(n,seed+117).ref,true)
 check('unmodified',data,data.rows,true)
}
console.table(stats)
