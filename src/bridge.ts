import {createConnection} from 'node:net'
import {frames,pack,socketPath} from './protocol.js'
import {TradeError} from './browser.js'
import type {Listing} from './trade.js'

function exchange(request:object):Promise<unknown>{
  return new Promise((resolve,reject)=>{
    const socket=createConnection(socketPath)
    const fail=()=>{socket.destroy();reject(new TradeError('CONNECT_EXTENSION'))}
    socket.setTimeout(52000,fail)
    socket.once('error',fail)
    socket.once('end',fail)
    socket.once('connect',()=>socket.write(pack(request)))
    const receive=frames(data=>{
      const reply=data as {value?:unknown,error?:string}
      if(reply.error)reject(new TradeError(/^[A-Z_0-9]+$/.test(reply.error)?reply.error:'NETWORK_ERROR'))
      else resolve(reply.value)
      socket.destroy()
    })
    socket.on('data',data=>{try{receive(data)}catch{fail()}})
  })
}
export function extensionSession(){
  let approval:unknown
  return {
    closed:()=>false, close:async()=>{},
    auth:async()=>String(await exchange({op:'auth'})),
    request:(path:string,body?:object)=>exchange({op:'read',path,body}),
    async confirm(item:Listing){
      approval=undefined
      approval=await exchange({op:'confirm',item})
      return typeof approval==='string'&&approval.length>0
    },
    async travel(item:Listing,url:string,currency:string,queryId?:string){
      const ticket=approval
      approval=undefined
      const result=await exchange({op:'travel',ticket,item,url,currency,queryId})
      if(result==='REQUESTED'||result==='MANUAL')return result
      return 'UNKNOWN' as const
    }
  }
}
