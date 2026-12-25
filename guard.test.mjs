import {screenTracks,checkTitles,handle} from './worker.mjs'
import {render} from './timing.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
const file=(title,n,end)=>({title,rows:Array.from({length:n},(_,i)=>({a:Math.round(end*(i+1)/n),b:Math.round(end*(i+1)/n)+1500,body:'Test'}))})
const a=file('Sample.Film.2020.mkv',840,6800000),b=file('Sample Film (2020)',830,6815000),c=file('Sample.Film.2020.HD',820,6798000),d=file('Unrelated.Title.2020',1530,7950000)
test('wrong film in provider catalogue excluded by title',()=>assert.deepEqual(checkTitles([a,d,b,c]),[a,b,c]))
test('wrong runtime excluded independently of title',()=>assert.deepEqual(screenTracks([a,b,c,d]),[a,b,c]))
test('two cuts alone are inconclusive',()=>assert.equal(screenTracks([a,d]).length,2))
test('explicit match retained',()=>assert.equal(screenTracks([a,b,c,{...d,score:100}]).length,4))
test('both live selection paths exclude falsely tagged high count translation',async()=>{
 const files=[a,d,b,c]
 const net=async u=>u.pathname.endsWith('.json')?Response.json({subtitles:u.host.startsWith('tr-')?[]:files.map((x,i)=>({lang:'tur',subtitleFileName:x.title,url:'https://subs5.strem.io/'+i+'.srt'}))}):new Response(render(files[+u.pathname[1]].rows))
 const result=await(await handle(new Request('https://example.org/subtitles/movie/tt1234567.json'),net)).json()
 assert.equal(result.subtitles.length,2)
 for(const x of result.subtitles)assert.ok((await(await handle(new Request(x.url),net)).text()).split(' --> ').length<900)
})