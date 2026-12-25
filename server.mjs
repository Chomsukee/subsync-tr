import {createServer} from 'node:http'
import {handle} from './worker.mjs'

const port=Number(process.env.PORT || 17848)
const host='127.0.0.1'
let base='http://'+host+':'+port
const server=createServer(async (req,res)=>{
  try {
    if(req.headers.host!==host+':'+server.address().port || !req.url.startsWith('/') || new URL(req.url,base).origin!==base){
      res.writeHead(403).end()
      return
    }
    if(!['GET','OPTIONS'].includes(req.method)){
      res.writeHead(405).end()
      return
    }
    const response=await handle(new Request(base+req.url,{method:req.method}))
    const body=Buffer.from(await response.arrayBuffer())
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(body)
  } catch {
    res.writeHead(502).end('Altyazı alınamadı.')
  }
})
server.listen(port,host,()=>{base='http://'+host+':'+server.address().port;console.log(base+'/manifest.json')})
