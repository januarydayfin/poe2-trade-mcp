import {inTrade} from './trade.js'

let port,tabId,approval
let until=0
function disconnect(){
  const active=port
  port=tabId=approval=undefined
  active?.disconnect()
  chrome.action.setBadgeText({text:''})
}
chrome.tabs.onRemoved.addListener(id=>{if(id===tabId)disconnect()})
async function execute(request){
  const [{result}]=await chrome.scripting.executeScript({target:{tabId},func:inTrade,args:[request]})
  return result??{error:'OPEN_TRADE'}
}
async function handle(request){
  if(Date.now()<until)return {error:'RATE_LIMITED'}
  if(request.op==='confirm'){
    approval=undefined
    const started=Date.now()
    await chrome.tabs.update(tabId,{active:true})
    const reply=await execute(request)
    if(reply.value!==true||Date.now()-started>45000)return {value:false}
    approval={ticket:crypto.randomUUID(),item:JSON.stringify(request.item),expires:Date.now()+15000}
    return {value:approval.ticket}
  }
  if(request.op==='travel'){
    const granted=approval
    approval=undefined
    if(!granted||granted.ticket!==request.ticket||granted.expires<Date.now()||
      granted.item!==JSON.stringify(request.item))return {value:'MANUAL'}
    const prefix='https://www.pathofexile.com/trade2/search/poe2/'
    const tab=await chrome.tabs.get(tabId)
    if(!tab.url?.startsWith(prefix)||!request.url.startsWith(prefix)||
      !new URL(request.url).href.startsWith(prefix))return {value:'MANUAL'}
    if(tab.url!==request.url){
      const selected=tabId
      const loaded=await new Promise(resolve=>{
        const finish=ok=>{clearTimeout(timeout);chrome.tabs.onUpdated.removeListener(listener);resolve(ok)}
        const listener=(id,change,updated)=>{
          // Trade can rewrite the query token. inTrade verifies league and row.
          if(id===selected&&change.status==='complete')finish(!!updated.url?.startsWith(prefix))
        }
        const timeout=setTimeout(()=>finish(false),6500)
        chrome.tabs.onUpdated.addListener(listener)
        chrome.tabs.update(selected,{url:request.url}).catch(()=>finish(false))
      })
      if(!loaded||selected!==tabId)return {value:'MANUAL'}
    }
    const ready=await execute({...request,op:'ready'})
    if(!ready.value||Date.now()>granted.expires)return {value:'MANUAL'}
  }
  const reply=await execute(request)
  if(reply.error==='RATE_LIMITED'){
    until=Date.now()+1000*(Number(reply.retry)||Math.max(1,(Date.parse(reply.retry)-Date.now())/1000)||60)
  }
  return reply
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.url!==chrome.runtime.getURL('popup.html'))return
  if(message.op==='status'){respond({connected:!!port});return}
  disconnect()
  if(message.op!=='connect'){respond({connected:false});return}
  tabId=message.tabId
  const active=chrome.runtime.connectNative('local.poe2_trade')
  port=active
  active.onDisconnect.addListener(()=>{
    void chrome.runtime.lastError
    if(active===port){port=undefined;disconnect();respond({connected:false})}
  })
  active.onMessage.addListener(async ({id,request})=>{
    if(active!==port)return
    const reply=await handle(request).catch(()=>({error:'OPEN_TRADE'}))
    if(active===port)active.postMessage({id,reply})
  })
  setTimeout(()=>{
    if(port===active){chrome.action.setBadgeText({text:'ON'});respond({connected:true})}
  },500)
  return true
})
