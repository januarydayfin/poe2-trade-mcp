// Serialized by chrome.scripting, runs only on the user-selected Trade tab.
export async function inTrade(request) {
  const origin='https://www.pathofexile.com'
  if(location.origin!==origin||!(location.pathname==='/trade2/search/poe2'||location.pathname.startsWith('/trade2/search/poe2/')))return {error:'OPEN_TRADE'}
  const text=document.title+'\n'+document.body.innerText.slice(0,500)
  if(/just a moment|один момент|security verification|verify you are human/i.test(text))return {error:'CHALLENGE'}
  if(!/LOG OUT|Logged in as/i.test(text))return {error:'LOGIN_REQUIRED'}
  const {op,path,body,item}=request
  if(op==='auth')return {value:'SIGNED_IN'}
  if(op==='confirm'){
    const prompt=`Открыть поиск в этой вкладке и перейти в убежище?\n${item.name} ${item.base}\nПродавец: ${item.seller}\nЦена: ${item.price.amount} ${item.price.currency}\nЗолото: ${item.fee??'неизвестно'}`
    return {value:window.confirm(prompt)}
  }
  if(op==='ready'||op==='travel'){
    const leaguePath=url=>url.origin===origin&&!url.search&&!url.hash&&
      /^\/trade2\/search\/poe2\/([^/]+)\/[\w-]+$/.exec(url.pathname)?.[1]
    const league=leaguePath(new URL(request.url))
    if(!league||league!==leaguePath(location)||!/^[a-f0-9]+$/.test(item.id)){
      return {value:op==='ready'?false:'MANUAL'}
    }
  }
  if(op==='ready'){
    const selector=`.row[data-id="${item.id}"]`
    if(document.querySelector(selector))return {value:true}
    return new Promise(resolve=>{
      const observer=new MutationObserver(()=>{
        if(document.querySelector(selector)){
          observer.disconnect()
          clearTimeout(timeout)
          resolve({value:true})
        }
      })
      const timeout=setTimeout(()=>{observer.disconnect();resolve({value:false})},4500)
      observer.observe(document.body,{subtree:true,childList:true})
    })
  }
  if(op==='travel'){
    if(!request.currency)return {value:'MANUAL'}
    const row=document.querySelector(`.row[data-id="${item.id}"]`)
    const seller=row?.querySelector('.right .info .profile-link')?.innerText.trim()
    const price=row?.querySelector('.right .price')?.innerText
    const compact=s=>s.replace(/[\s,]/g,'')
    const expected=`${item.price.amount}×${request.currency}${item.fee==null?'':`Fee:${item.fee}`}`
    const button=[...(row?.querySelectorAll('button')??[])].find(b=>b.innerText.trim()==='Travel to Hideout')
    if(!button||button.disabled||!price||seller!==item.seller||
      compact(price).replace(/^(Asking|Exact)Price:/,'')!==compact(expected))return {value:'MANUAL'}
    button.click()
    return new Promise(resolve=>{
      const observer=new MutationObserver(()=>{
        if(button.innerText.trim()==='Teleporting!'){
          observer.disconnect()
          clearTimeout(timeout)
          resolve({value:'REQUESTED'})
        }
      })
      const timeout=setTimeout(()=>{observer.disconnect();resolve({value:'UNKNOWN'})},6000)
      observer.observe(button,{subtree:true,childList:true,characterData:true})
    })
  }
  const search=/^search\/poe2\/[^/?#\\]+$/.test(path)
  if(op!=='read'||typeof path!=='string'||search!==!!body||
    !/^(data\/(leagues|filters|stats|static)|search\/poe2\/[^/?#\\]+|fetch\/[a-f0-9,]+\?query=[\w-]+&realm=poe2(?:&pseudos%5B%5D=[\w.%-]+)*)$/.test(path)||
    new URL('/api/trade2/'+path,origin).pathname!=='/api/trade2/'+path.split('?')[0])return {error:'INVALID_PATH'}
  try{
    const res=await fetch('/api/trade2/'+path,{
      method:search?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
      body:search?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)
    })
    if(res.status===429)return {error:'RATE_LIMITED',retry:res.headers.get('retry-after')}
    if(res.status===401)return {error:'LOGIN_REQUIRED'}
    if(res.headers.get('content-type')?.includes('text/html'))return {error:'CHALLENGE'}
    if(!res.ok)return {error:`HTTP_${res.status}`}
    const value=await res.json()
    if(path.startsWith('fetch/')){
      for(const row of value.result){
        if(!row?.listing)continue
        const {account,price,fee,hideout_token}=row.listing
        row.listing={account:{name:account?.name,online:!!account?.online},price,fee,
          hideout_token:hideout_token?'present':undefined}
      }
    }
    return {value}
  }catch{return {error:'NETWORK_ERROR'}}
}
