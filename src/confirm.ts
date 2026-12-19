import {origin,type Session} from './browser.js'
import type {Listing} from './trade.js'

export async function confirmLocal(session:Session,item:Listing){
  if('confirm' in session)return session.confirm(item)
  const page=await session.context.newPage()
  try{
    await page.setContent(`<meta charset="utf-8"><title>PoE 2 Trade MCP</title>
      <main style="font:20px system-ui;max-width:600px;margin:10vh auto">
      <h2>Перейти в убежище продавца?</h2><pre style="white-space:pre-wrap"></pre>
      <button autofocus>Отмена</button> <button>Телепортироваться</button></main>`)
    await page.evaluate(message=>{
      document.querySelector('pre')!.textContent=message
      document.querySelectorAll('button').forEach((button,i)=>{
        button.onclick=event=>{
          if(event.isTrusted&&!document.body.dataset.decision)
            document.body.dataset.decision=i?'yes':'no'
        }
      })
    },`${item.name} ${item.base}\nПродавец: ${item.seller}\nЦена: ${item.price?.amount} ${item.price?.currency}\nЗолото: ${item.fee??'неизвестно'}`)
    await page.bringToFront()
    const decision=await page.waitForFunction(()=>document.body.dataset.decision,null,{timeout:45000})
    return page.url()==='about:blank'&&await decision.jsonValue()==='yes'
  }finally{await page.close().catch(()=>{})}
}

// Let Trade submit its own action. Do not persist or replay a hideout token.
export function matchesDisplay(item:Listing,currency:string,display:{seller:string,price:string}){
  if(!item.price||item.seller!==display.seller||!currency)return false
  const compact=(s:string)=>s.replace(/[\s,]/g,'')
  const expected=`${item.price.amount}×${currency}${item.fee==null?'':`Fee:${item.fee}`}`
  return compact(display.price).replace(/^(Asking|Exact)Price:/,'')===compact(expected)
}
export async function requestTravel(session:Session,item:Listing,url:string,currency:string,queryId?:string){
  if(!url.startsWith(origin+'/trade2/search/poe2/')||!/^[a-f0-9]+$/.test(item.id))return 'MANUAL'
  if('travel' in session){
    if(!queryId||!/^[\w-]+$/.test(queryId))return 'MANUAL'
    return session.travel(item,url,currency,queryId)
  }
  if(!currency)return 'MANUAL'
  const page=await session.context.newPage()
  try{
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:12000})
    const button=page.locator(`.row[data-id="${item.id}"]`).getByRole('button',{name:'Travel to Hideout',exact:true})
    if(!await button.waitFor({timeout:6000}).then(()=>true,()=>false))return 'MANUAL'
    if(page.url()!==url||!await button.isEnabled()||await session.auth()!=='SIGNED_IN')return 'MANUAL'
    const display=await button.evaluate(el=>{
      const row=el.closest('.row[data-id]')
      return {seller:row?.querySelector<HTMLElement>('.right .info .profile-link')?.innerText.trim()??'',
        price:row?.querySelector<HTMLElement>('.right .price')?.innerText??''}
    })
    if(!matchesDisplay(item,currency,display))return 'MANUAL'
    const response=page.waitForResponse(r=>r.url()===origin+'/api/trade2/whisper'&&r.request().method()==='POST',
      {timeout:10000}).catch(()=>null)
    const clicked=await button.evaluate((el,{display,url,id})=>{
      const row=el.closest<HTMLElement>('.row[data-id]')
      if(location.href!==url||row?.dataset.id!==id||!(el instanceof HTMLButtonElement)||el.disabled||
        row.querySelector<HTMLElement>('.right .info .profile-link')?.innerText.trim()!==display.seller||
        row.querySelector<HTMLElement>('.right .price')?.innerText!==display.price)return false
      el.click()
      return true
    },{display,url,id:item.id})
    if(!clicked)return 'MANUAL'
    const reply=await response
    if(!reply?.ok())return 'UNKNOWN'
    return await page.getByText(/Success! Teleporting|^Teleporting!$/).first().waitFor({timeout:3000})
      .then(()=>'REQUESTED' as const,()=>'UNKNOWN' as const)
  }finally{await page.close().catch(()=>{})}
}
