import {readOne} from './read.js'

const button = document.querySelector('#read')
const connect = document.querySelector('#connect')
const output = document.querySelector('output')
let connected=false
function status(reply){
  connected=!!reply?.connected
  connect.textContent=connected?'Отключить MCP':'Подключить MCP'
}
chrome.runtime.sendMessage({op:'status'}).then(status)
connect.onclick=async()=>{
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(!connected&&!tab?.url?.startsWith('https://www.pathofexile.com/trade2/search/poe2/')){
    output.textContent=messages.OPEN_TRADE
    return
  }
  const op=connected?'disconnect':'connect'
  connect.disabled=true
  try{
    status(await chrome.runtime.sendMessage({op,tabId:tab.id}))
    output.textContent=connected?'MCP подключён':op==='disconnect'?'MCP отключён':'Ошибка запуска Native Messaging. Проверь ID расширения.'
  }finally{connect.disabled=false}
}
const messages = {
  OPEN_TRADE: 'Открой поиск на www.pathofexile.com/trade2/search/poe2 и выбери лигу.',
  CHALLENGE: 'Сайт запросил проверку. Операция остановлена.',
  LOGIN_REQUIRED: 'Войди на сайт и вернись к поиску.',
  RATE_LIMITED: 'Достигнут лимит запросов. Повтори позже.',
  EMPTY: 'Поиск выполнен. Подходящих лотов нет.',
  MISSING: 'Лот исчез из выдачи.',
  SCHEMA_CHANGED: 'Неожиданный формат ответа.',
  NETWORK_ERROR: 'Сетевой запрос не завершён.'
}

button.onclick = async () => {
  button.disabled = true
  output.textContent = 'Проверяю…'
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
    if (!tab?.url?.startsWith('https://www.pathofexile.com/trade2/search/poe2/')) {
      output.textContent = messages.OPEN_TRADE
      return
    }
    const [{result}] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:readOne})
    output.textContent = result.status === 'OK'
      ? `OK · ${result.league}\n${result.name} ${result.base}\n${result.price} ${result.currency}`
      : `${result.status} · ${messages[result.status] ?? 'Запрос отклонён.'}`
  } catch {
    output.textContent = 'Не удалось прочитать вкладку. Проверь адрес и разрешение расширения.'
  }
}
