import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'

export const directory=join(homedir(),'.poe2-trade-mcp')
export function resolveSocketPath(platform:NodeJS.Platform=process.platform,home=homedir()){
  if(platform==='win32'){
    const scope=createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0,16)
    return `\\\\.\\pipe\\poe2-trade-mcp-${scope}`
  }
  return join(home,'.poe2-trade-mcp','chrome.sock')
}
export const socketPath=resolveSocketPath()

export function pack(data:unknown){
  const payload=Buffer.from(JSON.stringify(data))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(payload.length)
  return Buffer.concat([header,payload])
}
export function frames(accept:(data:unknown)=>void){
  let buffer:Buffer=Buffer.alloc(0)
  return (chunk:Buffer|string)=>{
    if(typeof chunk==='string')throw Error('BINARY_REQUIRED')
    buffer=Buffer.concat([buffer,chunk])
    while(buffer.length>=4){
      const size=buffer.readUInt32LE()
      if(size===0||size>16*1024*1024)throw Error('INVALID_SIZE')
      if(buffer.length<4+size)return
      const data=JSON.parse(buffer.subarray(4,4+size).toString())
      buffer=buffer.subarray(4+size)
      accept(data)
    }
  }
}
