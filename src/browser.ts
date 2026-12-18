import { chromium } from 'playwright'
import { mkdir, rmdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const origin = 'https://www.pathofexile.com'
export class TradeError extends Error {
  constructor(public code:string){ super(code) }
}
export function classify({status,text}:{status:number,text:string}) {
  if (!status) return 'NETWORK_ERROR'
  if (status===429) return 'RATE_LIMITED'
  if (/just a moment|один момент|security verification|verify you are human|cf-chl/i.test(text)) return 'CHALLENGE'
  if (status===401 || /log ?in|sign ?in|войти/i.test(text)) return 'LOGIN_REQUIRED'
  if (status===200 && /LOG OUT|Logged in as/i.test(text)) return 'SIGNED_IN'
  return 'SCHEMA_CHANGED'
}
export function gate(){
  let until=0
  return (seconds?:number)=>{
    if(seconds) until=Math.max(until,Date.now()+seconds*1000)
    else if(Date.now()<until) throw new TradeError('RATE_LIMITED')
  }
}
const sharedGate=gate()
export function requestGate(){return sharedGate}
export async function lock(dir:string){
  const path=join(dir,'session.lock')
  await mkdir(path,{mode:0o700}).catch(()=>{throw new TradeError('PROFILE_BUSY')})
  return async()=>{await rmdir(path).catch(()=>{})}
}
export async function openSession(){
  const check=requestGate()
  check()
  const dir=join(homedir(),'.poe2-trade-mcp')
  await mkdir(dir,{recursive:true,mode:0o700})
  const release=await lock(dir)
  const context=await chromium.launchPersistentContext(join(dir,'profile'),{
    headless:false,channel:'chrome',acceptDownloads:false
  }).catch(async()=>{await release();throw new TradeError('BROWSER_UNAVAILABLE')})
  context.once('close',release)
  const page=context.pages()[0]??await context.newPage()
  await page.goto(origin+'/trade2/search/poe2',{waitUntil:'domcontentloaded'}).catch(()=>{})
  async function auth(){
    check()
    if(!page.url().startsWith(origin+'/')) return 'LOGIN_REQUIRED'
    const text=await page.evaluate(()=>document.title+'\n'+document.body.innerText.slice(0,500)).catch(()=>'')
    return classify({text,status:text?200:0})
  }
  async function request(path:string,body?:object):Promise<unknown>{
    if(!/^(data\/(leagues|filters|stats|static)|search\/poe2\/[^/?#]+|fetch\/[\da-f,]+\?.+)$/.test(path)
      || new URL('/api/trade2/'+path,origin).pathname!=='/api/trade2/'+path.split('?')[0]) throw new TradeError('INVALID_PATH')
    const state=await auth()
    if(state!=='SIGNED_IN') throw new TradeError(state)
    const reply=await page.evaluate(async ({path,body,origin})=>{
      if(location.origin!==origin) throw Error()
      const response=await fetch(origin+'/api/trade2/'+path,{
        method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
        body:body?JSON.stringify(body):undefined
      })
      return {status:response.status,text:await response.text(),retry:response.headers.get('retry-after')}
    },{path,body,origin}).catch(()=>{throw new TradeError('NETWORK_ERROR')})
    if(reply.status===429){
      check(Number(reply.retry)||Math.max(1,(Date.parse(reply.retry??'')-Date.now())/1000)||60)
      throw new TradeError('RATE_LIMITED')
    }
    if(reply.status===401) throw new TradeError('LOGIN_REQUIRED')
    if(reply.text.trimStart().startsWith('<')) throw new TradeError(classify(reply))
    if(reply.status!==200) throw new TradeError('HTTP_'+reply.status)
    try{return JSON.parse(reply.text)}catch{throw new TradeError('SCHEMA_CHANGED')}
  }
  return {auth,request,context,closed:()=>page.isClosed(),close:()=>context.close()}
}
export type Session=Awaited<ReturnType<typeof openSession>>|ReturnType<typeof import('./bridge.js').extensionSession>
