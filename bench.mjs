import {handle} from './worker.mjs'
import {render,parse} from './timing.mjs'
export function sample(n=840,seed=19,scale=1,d=()=>0){
 let t=15000
 const rows=Array.from({length:n},(_,i)=>{seed=seed*16807%2147483647;t+=3900+seed%4600;return {a:t,b:t+1000,body:'test '+i}})
 const ref=rows.map((r,i)=>{let a=Math.round(r.a*scale)+d(i);return {...r,a,b:a+1000}})
 return {rows,ref}
}
export async function run({rows,ref},fn=handle){
 const net=()=>async u=>u.pathname.endsWith('.json')?Response.json({subtitles:u.hostname.startsWith('tr-')?[]:['tur','eng'].map((lang,i)=>({lang,filename:i?'Demo.S01E03.WEB-DL.mkv':'Other.WEB-DL',url:'https://subs5.strem.io/'+i+'.srt'}))}):new Response(render(u.pathname.startsWith('/0')?rows:ref))
 let report
 const {subtitles}=await(await fn(new Request('https://example.org/subtitles/series/tt1234567:1:3/filename=Demo.S01E03.WEB-DL.mkv.json'),net(),r=>report=r)).json()
 const out=parse(await(await fn(new Request(subtitles[0].url),net())).text())
 const errors=out.map((r,i)=>Math.abs(r.a-ref[i].a))
 return {mode:report.correction,count:out.length,hits:errors.filter(x=>x<=450).length,max:Math.max(...errors),ms:report.elapsedMs}
}
