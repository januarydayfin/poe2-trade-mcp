const TRADE_URL='https://www.pathofexile.com/trade2/search/poe2'
const isTradeUrl=url=>url===TRADE_URL||Boolean(url?.startsWith(TRADE_URL+'/'))

const toggle=document.querySelector('#toggle')
const openMarket=document.querySelector('#open-market')
const output=document.querySelector('#status')
const brandIcon=document.querySelector('#brand-icon')

let state={connected:false,tabId:undefined}

async function render(reply,message){
  state={connected:Boolean(reply?.connected),tabId:reply?.connected?reply.tabId:undefined}
  toggle.checked=state.connected
  if(brandIcon?.dataset)brandIcon.dataset.active=String(state.connected)
  if(message){
    output.textContent=message
    return
  }
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true}).catch(()=>[])
  if(state.connected){
    output.textContent=tab?.id===state.tabId?'Подключён к этой вкладке':'Подключён к вкладке рынка'
  }else if(isTradeUrl(tab?.url)){
    output.textContent='Отключён · вкладка готова'
  }else{
    output.textContent='Отключён · откройте рынок'
  }
}

chrome.runtime.onMessage.addListener(message=>{
  if(message?.op==='state')void render(message)
})

toggle.disabled=true
chrome.runtime.sendMessage({op:'status'})
  .then(reply=>render(reply))
  .catch(()=>render({connected:false}))
  .finally(()=>{toggle.disabled=false})

toggle.onchange=async()=>{
  if(!state.connected){
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true}).catch(()=>[])
    if(!isTradeUrl(tab?.url)){
      await render({connected:false},'Откройте рынок и включите свич на его вкладке.')
      return
    }
    toggle.disabled=true
    output.textContent='Подключаю…'
    try{
      const reply=await chrome.runtime.sendMessage({op:'connect',tabId:tab.id})
      await render(reply,reply?.connected?undefined:'Ошибка Native Messaging. Проверьте setup.sh --check.')
    }finally{
      toggle.disabled=false
    }
    return
  }
  toggle.disabled=true
  try{
    const reply=await chrome.runtime.sendMessage({op:'disconnect'})
    await render(reply)
  }finally{
    toggle.disabled=false
  }
}

openMarket.onclick=async()=>{
  if(state.connected&&state.tabId!==undefined){
    const tab=await chrome.tabs.get(state.tabId).catch(()=>undefined)
    if(tab&&isTradeUrl(tab.url)){
      await chrome.tabs.update(tab.id,{active:true})
      if(tab.windowId!==undefined)await chrome.windows?.update?.(tab.windowId,{focused:true})
      window.close?.()
      return
    }
  }
  await chrome.tabs.create({url:TRADE_URL})
  window.close?.()
}
