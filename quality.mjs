// Technical quality only. Never use text length as proof of semantic accuracy.
export function quality(rows){
 if(!rows.length)return 0
 let tr=0,foreign=0,damage=0,repeat=0,rushed=0,wide=0,collision=0
 let prev
 for(const r of rows){
  const s=r.body.trim()
  if(/[ĞğİıŞş]|\b(?:bir|ben|sen|evet|hayır|ve|bu|çok|ama|ne|için|değil)\b/i.test(s))tr++
  else if(/\b(?:the|you|this|your|that|are|don't|have|will|with)\b/i.test(s))foreign++
  if(!s||/�|Ã.|Ä±|ÅŸ|[\u0000-\u0008]/.test(s))damage++
  if(prev?.body===s&&s.length>14)repeat++
  if(s.length>20&&s.length*1000>22*(r.b-r.a))rushed++
  if(s.length>100||s.split('\n').length>3)wide++
  if(prev&&prev.b>r.a+300)collision++
  prev=r
 }
 const languagePenalty=rows.length>=40&&tr<rows.length*.04&&foreign>rows.length*.25 ? .5 : 0
 return Math.max(0,1-languagePenalty-(damage*5+repeat*1.2+rushed*.35+wide*.6+collision*.4)/rows.length)
}
export function groupOf(s){
 const end=String(s||'').replace(/\.(mkv|mp4|avi|webm|srt|vtt)$/i,'').replace(/\.(tr|tur|eng|en)$/i,'')
 if(/-\[YTS\.[A-Z]+\s*-\s*YTS\.[A-Z]+\]?$/i.test(end))return 'yts'
 const bracket=end.match(/-\[(yts\.(?:ag|mx|am)|[a-z\d]{2,20})\]$/i)
 if(bracket)return bracket[1].split('.')[0].toLowerCase()
 const g=end.match(/-([a-z\d]{2,20})(?:\[[^\]]{1,40}\])?$/i)?.[1]?.toLowerCase()
 return g&&!/^(dl|rip|ray|remux|web|hdr|dts|hd|ma|x26[45]|[0-9]+p?)$/.test(g)?g:''
}
export function groupMatch(name,x){
 const g=groupOf(name)
 if(!g)return false
 return String(x.releaseGroup||'').toLowerCase()===g||String(x.info||'').toLowerCase().split(/[^a-z0-9]+/).includes(g)
}
export function hashMatch(sub,extra,hashed){
 const hash=extra.get('videoHash')||''
 if(!/^[\da-f]{16}$/i.test(hash))return false
 if(sub.videoSize&&+extra.get('videoSize')&&+sub.videoSize!==+extra.get('videoSize'))return false
 const value=sub.videoHash||sub.moviehash||sub.movieHash
 return value?typeof value==='string'&&value.toLowerCase()===hash.toLowerCase():hashed&&sub.m==='h'
}
export function validProfile(row,name,pin){
 if(!row||row.pin!==pin||groupOf(name)!==row.release_group||!row.release_group)return
 const words=name.toLowerCase().replace(/blu[ ._-]+ray/g,'bluray').split(/[^a-z0-9]+/)
 if(!row.required_tokens?.length||!row.required_tokens.every(t=>words.includes(t)))return
 if(row.rate>=.95&&row.rate<=1.05&&Number.isInteger(row.shift_ms)&&Math.abs(row.shift_ms)<=91000)
  return {fix:{scale:row.rate,shift:row.shift_ms}}
}
