export function parse(text){
 const rows=[]
 const time=(h,m,s,f)=>Number(h||0)*3600000+Number(m)*60000+Number(s)*1000+Number(f.padEnd(3,'0'))
 for(const piece of text.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n/)){
  const m=piece.match(/^(?:(\d{1,3}):)?(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(?:(\d{1,3}):)?(\d\d):(\d\d)[,.](\d{1,3})[^\n]*\n([\s\S]+)/m)
  if(!m)continue
  const a=time(...m.slice(1,5)),b=time(...m.slice(5,9)),body=m[9].trim().replace(/<[^>]*>/g,'').replaceAll('-->','→')
  if(body&&b>a&&b<86400000)rows.push({a,b,body})
 }
 return rows.sort((x,y)=>x.a-y.a)
}
function clock(t){
 const n=Math.round(t)
 return new Date(n).toISOString().slice(11,23)
}
const speaker=/^[-–—]/u
const trailing=/^(ve|veya|ama|çünkü|ancak|fakat|bir|bu|şu|ya|hem|her|hiçbir|ile|çok|daha|en|ne)$/iu
const leading=/^(de|da|ki|mi|mı|mu|mü|için|gibi|kadar|üzere|diye|olarak|ile)[.?!,]*$/iu
export function wrap(body){
 const clean=body.replace(/[\u200b\ufeff]/gu,'').replace(/\u00a0/g,' ').trim().replace(/[ \t]+/g,' ')
 const lines=clean.split(/\s*\n\s*/u)
 if(lines.length>1&&(lines.some(s=>speaker.test(s))||lines.some(s=>/^[♪♫\[(]/u.test(s))))return lines.join('\n')
 const text=lines.join(' ')
 if(text.length<=42||text.length>240)return text.length>240?clean:text
 let best=Infinity,out=text
 const words=text.split(' ')
 let pos=0
 for(let i=0;i<words.length-1;i++){
  pos+=words[i].length
  const a=pos,b=text.length-pos-1
  const prev=words[i],next=words[i+1]
  let score=100*Math.max(0,a-42,b-42)+Math.abs(a-b)+(a>b?3:0)
  if(/[.,;:!?…]["”’)]?$/.test(prev))score-=13
  if(/^(ama|ve|fakat|ancak|çünkü|veya)$/iu.test(next))score-=7
  if(trailing.test(prev)||leading.test(next)||/^[([{“]$/.test(prev)||speaker.test(prev)&&prev.length===1)score+=22
  if(/^\p{Lu}/u.test(prev)&&/^\p{Lu}/u.test(next)&&!/[.!?]$/.test(prev))score+=14
  if(i===0||i===words.length-2)score+=28
  if(score<best){out=text.slice(0,pos)+'\n'+text.slice(pos+1);best=score}
  pos++
 }
 return out
}
export function readable(rows,{scale=1,shift=0}={}){
 const repair=s=>s.replace(/Äž/g,'Ğ').replace(/Ã‡/g,'Ç').replace(/Ã–/g,'Ö').replace(/Ãœ/g,'Ü').replace(/â€™/g,'’').replace(/â€¦/g,'…').replace(/Ã¼/g,'ü').replace(/Ã¶/g,'ö').replace(/Ä±/g,'ı').replace(/Ä°/g,'İ').replace(/ÅŸ/g,'ş').replace(/ÄŸ/g,'ğ').replace(/Ã§/g,'ç')
 rows=rows.map(r=>({...r,body:repair(r.body).split('\n').filter(l=>!/^\s*(?:https?:\/\/)?(?:www\.)?(?:opensubtitles\.(?:org|com)|turkcealtyazi\.org)\/\S+\s*$/i.test(l)&&!/^\s*(?:https?:\/\/|www\.)?(?:www\.)?(?:opensubtitles\.(?:org|com)|turkcealtyazi\.org)(?:\/\S*)?\s*$/i.test(l)).join('\n').trim()})).filter(r=>r.body)
 const ms=t=>Math.round(t*scale+shift)
 return rows.map(({a,b,body},i)=>{
  const start=Math.max(0,ms(a)),end=ms(b)
  const next=i+1<rows.length?ms(rows[i+1].a):end
  const text=wrap(body)
  const goal=Math.max(1450,Math.ceil(text.length*1000/(text.length>84?15:16)))
  const until=Math.min(next-85,start+goal,start+6500,end+1250)
  return {a:start,b:end<=start?end:next>start+200&&end>next?next-40:Math.max(end,until),body:text}
 })
}
export function render(rows,{scale=1,shift=0}={}){
 let v='WEBVTT\n\n'
 for(const row of rows){
  const a=Math.max(0,Math.round(row.a*scale+shift)),b=Math.round(row.b*scale+shift)
  if(b>a&&b<86400000)v+=clock(a)+' --> '+clock(b)+'\n'+row.body+'\n\n'
 }
 return v
}
// Vote on offsets, then require independent agreement across eight sections.
export function fit(tr,en){
 if(Math.min(tr.length,en.length)<40||tr.at(-1).a-tr[0].a<90000)return null
 const n=Math.min(320,tr.length),sample=Array.from({length:n},(_,i)=>tr[Math.floor(i*tr.length/n)].a)
 const candidates=[]
 for(const scale of [1,24/25,25/24,960/1001,1001/960,1000/1001,1001/1000]){
  const bins=new Map()
  let i=0
  for(const s of sample){
   const t=s*scale
   while(i<en.length&&en[i].a<t-90000)i++
   for(let k=i;k<en.length&&en[k].a<=t+90000;k++){
    const d=en[k].a-t,key=Math.round(d/200)
    if(!bins.has(key))bins.set(key,[])
    bins.get(key).push(d)
   }
  }
  const peaks=[...bins.values()].sort((a,b)=>b.length-a.length).slice(0,6)
  for(const peak of peaks){
   const shift=peak.sort((a,b)=>a-b)[Math.floor(peak.length/2)]
   const sections=Array.from({length:8},()=>[])
   let score=0,j=0
   for(let k=0;k<n;k++){
    const t=sample[k]*scale+shift
    while(j<en.length&&en[j].a<t-350)j++
    if(j<en.length&&Math.abs(en[j].a-t)<=350){
     sections[Math.floor(k*8/n)].push(en[j].a-t)
     score+=1-Math.abs(en[j++].a-t)/700
    }
   }
   const median=a=>a.sort((x,y)=>x-y)[a.length>>1]
   const weak=Math.min(...sections.map(a=>a.length))*8/n
   const offset=median(sections.flat())||0
   const spread=Math.max(...sections.map(a=>Math.abs((median(a)??0)-offset)))
   candidates.push({shift:shift+offset,scale,score:score/n,weak,spread})
  }
 }
 candidates.sort((a,b)=>b.score-a.score)
 const best=candidates[0]
 if(!best||best.score<.46||best.weak<.34||best.spread>195)return null
 if(candidates.some(c=>best.score-c.score<.095&&sample.some(t=>Math.abs((best.scale-c.scale)*t+best.shift-c.shift)>650)))return null
 if(tr.length<360||en.length<360)return best.score>=.56?best:null
 // Recheck every cue, pairing each reference point at most once.
 const parts=Array.from({length:12},()=>[])
 let j=0
 for(let k=0;k<tr.length;k++){
  const t=tr[k].a*best.scale+best.shift
  while(j<en.length&&en[j].a<t-450)j++
  while(j+1<en.length&&Math.abs(en[j+1].a-t)<Math.abs(en[j].a-t))j++
  if(j<en.length&&Math.abs(en[j].a-t)<=450)parts[Math.floor(12*k/tr.length)].push(en[j++].a-t)
 }
 const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
 const hits=parts.flat()
 const delta=median(hits)
 if(hits.length<tr.length*.55||parts.some(p=>p.length<tr.length*.033||Math.abs(median(p)-delta)>165))return null
 if(median(hits.map(v=>Math.abs(v-delta)))>185)return null
 return {...best,shift:Math.round(best.shift+delta),coverage:hits.length/tr.length}
}

export function overlap(tr,ref){
 if(Math.min(tr.length,ref.length)<30)return 0
 let j=0,hits=0
 for(const row of tr){
  while(j<ref.length&&ref[j].a<row.a-260)j++
  if(j<ref.length&&Math.abs(ref[j].a-row.a)<=260){hits++;j++}
 }
 return 2*hits/(tr.length+ref.length)
}

export function ass(rows,{scale=1,shift=0}={}){
 const time=t=>clock(Math.min(86399990,Math.max(0,Math.round((t*scale+shift)/10)*10))).slice(0,-1).replace(/^0/,'')
 let out='[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,56,&H00FFFFFF,&H00FFFFFF,&H00101010,&H80000000,0,0,0,0,100,100,0,0,1,2.6,1,2,85,85,54,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'
 for(const {a,b,body} of rows){
  const txt=body.replace(/\{[^}]*\}/g,'').replace(/[{}\\\x00-\x09\x0b-\x1f]/g,'').replace(/\n/g,'\\N')
  if(txt&&time(a)!==time(b))out+='Dialogue: 0,'+time(a)+','+time(b)+',Default,,0,0,0,,'+txt+'\n'
 }
 return out
}
