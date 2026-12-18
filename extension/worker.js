import {inTrade} from './trade.js'

const TRADE_ROOT='https://www.pathofexile.com/trade2/search/poe2'
const ACTIVE_ICONS={16:'icons/active-16.png',32:'icons/active-32.png',48:'icons/active-48.png',128:'icons/active-128.png'}
const INACTIVE_ICONS={16:'icons/inactive-16.png',32:'icons/inactive-32.png',48:'icons/inactive-48.png',128:'icons/inactive-128.png'}
const isTradeUrl=url=>url===TRADE_ROOT||Boolean(url?.startsWith(TRADE_ROOT+'/'))

let port,tabId,approval
let until=0

function setToolbarIcon(active){
  chrome.action.setIcon({path:active?ACTIVE_ICONS:INACTIVE_ICONS})
  chrome.action.setBadgeText({text:''})
}

function disconnect(notify=true){
  const hadState=Boolean(port||tabId!==undefined)
  const active=port
  port=tabId=approval=undefined
  active?.disconnect()
  setToolbarIcon(false)
  if(notify&&hadState){
    Promise.resolve(chrome.runtime.sendMessage({op:'state',connected:false})).catch(()=>{})
  }
}

chrome.runtime.onStartup?.addListener(()=>setToolbarIcon(false))
chrome.runtime.onInstalled?.addListener(()=>setToolbarIcon(false))
chrome.tabs.onRemoved.addListener(id=>{if(id===tabId)disconnect()})
chrome.tabs.onUpdated.addListener((id,change,updated)=>{
  if(id!==tabId)return
  if((change.url!==undefined&&!isTradeUrl(change.url))||
    (change.status==='complete'&&!isTradeUrl(updated?.url)))disconnect()
})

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
    const prefix=TRADE_ROOT+'/'
    const tab=await chrome.tabs.get(tabId).catch(()=>undefined)
    if(!isTradeUrl(tab?.url)||!request.url.startsWith(prefix)||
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
  ;(async()=>{
    if(message.op==='status'){
      if(port&&tabId!==undefined){
        const tab=await chrome.tabs.get(tabId).catch(()=>undefined)
        if(!isTradeUrl(tab?.url))disconnect(false)
      }
      respond(port&&tabId!==undefined?{connected:true,tabId}:{connected:false})
      return
    }
    disconnect(false)
    if(message.op!=='connect'){respond({connected:false});return}
    const tab=await chrome.tabs.get(message.tabId).catch(()=>undefined)
    if(!isTradeUrl(tab?.url)){respond({connected:false,error:'OPEN_TRADE'});return}
    tabId=tab.id
    const active=chrome.runtime.connectNative('local.poe2_trade')
    port=active
    let settled=false
    const finish=reply=>{if(!settled){settled=true;respond(reply)}}
    active.onDisconnect.addListener(()=>{
      void chrome.runtime.lastError
      if(active===port){
        port=undefined
        disconnect(settled)
        finish({connected:false,error:'NATIVE_HOST'})
      }
    })
    active.onMessage.addListener(async ({id,request})=>{
      if(active!==port)return
      const reply=await handle(request).catch(()=>({error:'OPEN_TRADE'}))
      if(active===port)active.postMessage({id,reply})
    })
    setTimeout(()=>{
      if(port===active){
        setToolbarIcon(true)
        finish({connected:true,tabId:tab.id})
      }
    },300)
  })()
  return true
})
