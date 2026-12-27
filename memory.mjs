// Local community server. No connection to a hosted database.
import {readFileSync} from 'node:fs'
import {groupOf,validProfile} from './quality.mjs'
const config=process.env.SUBSYNC_CONFIG ? JSON.parse(readFileSync(process.env.SUBSYNC_CONFIG,'utf8')) : {}
const history=new Map()
const health=new WeakMap()
export function observe(net,host,scope,status,now=Date.now()){
 let state=health.get(net)
 if(!state){state=new Map();health.set(net,state)}
 let record=state.get(host)
 if(!record){record={empty:new Map()};state.set(host,record)}
 for(const [k,t] of record.empty)if(now-t>120000)record.empty.delete(k)
 if(status==='ok')record.empty.clear()
 else record.empty.set(scope,now)
 if(record.empty.size>32)record.empty.delete(record.empty.keys().next().value)
 return {status,degraded:record.empty.size>=3}
}
export function metadata(x,mode){
 const u=new URL(x.url)
 if(u.search||u.hash||u.username||u.password||u.protocol!=='https:'||u.href.length>520||x.rows.length<40)return
 return {lang:'tur',url:u.href,subtitleFileName:String(x.title||'').slice(0,200),
  movieReleaseName:x.info.trim().slice(0,320),fpsMilli:x.fps||0,
  starts:x.rows.map(r=>r.a),mode:String(mode).slice(0,600)}
}

export function save(net,x,pin,mode){
 if(net!==fetch||!x.tr||x.forced||!x.scope||!pin)return
 const meta=metadata(x,mode)
 if(!meta)return
 if(history.size>=64)history.delete(history.keys().next().value)
 history.set(pin,{scope:x.scope,meta:{...meta,source:x.source},until:Date.now()+1800000})
}
export async function recall(net,scope){
 if(net!==fetch)return []
 return [...history.values()].filter(x=>x.scope===scope&&x.until>Date.now()).map(x=>x.meta).slice(-16)
}
export async function personal(net,scope,edition){
 return net===fetch?config.subtitles?.[scope]?.[edition]||'':''
}
export async function verifiedProfile(net,scope,name,pin){
 if(net!==fetch)return
 return validProfile(config.profiles?.[scope]?.[groupOf(name)],name,pin)
}
export async function preferred(net,scope,key){
 if(net===fetch&&key)return config.preferences?.[scope]?.[key]
}
