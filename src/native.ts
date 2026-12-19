#!/opt/homebrew/bin/node
import {createServer,createConnection,type Socket} from 'node:net'
import {mkdir,chmod,unlink} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {directory,socketPath,frames,pack} from './protocol.js'

// Keep the original direct Chrome registration working until setup.sh migrates it.
const extensionId=process.env.POE2_EXTENSION_ID??'kfnhihoamjkmiddfijofcnaodkfihogm'
if(!/^[a-p]{32}$/.test(extensionId)||process.argv[2]!==`chrome-extension://${extensionId}/`)process.exit(1)
if(process.platform!=='win32'){
  process.umask(0o077)
  await mkdir(directory,{recursive:true,mode:0o700})
  await chmod(directory,0o700)
}
let pending:{id:string,socket:Socket}|undefined
const server=createServer(socket=>{
  socket.setTimeout(55000,()=>socket.destroy())
  socket.on('error',()=>socket.destroy())
  socket.on('close',()=>{if(pending?.socket===socket)pending=undefined})
  const read=frames(request=>{
    if(pending){socket.end(pack({error:'BUSY'}));return}
    const id=randomUUID()
    const msg=pack({id,request})
    if(msg.length>1024*1024){socket.destroy();return}
    pending={id,socket}
    process.stdout.write(msg)
  })
  socket.on('data',data=>{try{read(data)}catch{socket.destroy()}})
})
const receive=frames(message=>{
  const response=message as {id:string,reply:unknown}
  if(!pending||response.id!==pending.id)return
  pending.socket.end(pack(response.reply))
  pending=undefined
})
process.stdin.on('data',data=>{try{receive(data)}catch{process.exit(1)}})
process.stdin.on('end',()=>{
  pending?.socket.destroy()
  server.close(()=>process.exit(0))
})
server.on('error',()=>process.exit(1))
// Only remove a stale socket after an unsuccessful connection attempt.
const probe=createConnection(socketPath)
probe.once('connect',()=>process.exit(1))
probe.once('error',async error=>{
  if(process.platform!=='win32'&&'code' in error&&error.code==='ECONNREFUSED')await unlink(socketPath)
  server.listen(socketPath)
})
