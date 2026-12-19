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
    const prompt=`Перейти в убежище продавца?\n${item.name} ${item.base}\nПродавец: ${item.seller}\nЦена: ${item.price.amount} ${item.price.currency}\nЗолото: ${item.fee??'неизвестно'}`
    return {value:window.confirm(prompt)}
  }
  if(op==='ready'){
    const leaguePath=url=>url.origin===origin&&!url.search&&!url.hash&&
      /^\/trade2\/search\/poe2\/([^/]+)\/[\w-]+$/.exec(url.pathname)?.[1]
    const league=leaguePath(new URL(request.url))
    if(!league||league!==leaguePath(location)||!/^[a-f0-9]+$/.test(item.id)){
      return {value:false}
    }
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
    if(!/^[a-f0-9]+$/.test(item?.id)||typeof request.queryId!=='string'||!/^[\w-]+$/.test(request.queryId)||
      !item.price||!item.seller)return {value:'MANUAL'}
    let row
    try{
      const check=await fetch(`/api/trade2/fetch/${item.id}?query=${request.queryId}&realm=poe2`,{
        method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},
        signal:AbortSignal.timeout(10000)
      })
      if(!check.ok||check.headers.get('content-type')?.includes('text/html'))return {value:'MANUAL'}
      row=(await check.json())?.result?.[0]
    }catch{return {value:'MANUAL'}}
    const l=row?.listing
    if(!row||row.id!==item.id||row.gone||
      l?.account?.name!==item.seller||
      l?.price?.amount!==item.price.amount||
      l?.price?.currency!==item.price.currency||
      (l?.fee??null)!==(item.fee??null)||
      typeof l?.hideout_token!=='string'||!l.hideout_token)return {value:'MANUAL'}
    const postWhisper=async continueToken=>{
      const res=await fetch('/api/trade2/whisper',{
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{
          Accept:'application/json',
          'Accept-Language':'en-US',
          'Content-Type':'application/json',
          'X-Requested-With':'XMLHttpRequest'
        },
        body:JSON.stringify(continueToken?{token:l.hideout_token,continue:continueToken}:{token:l.hideout_token}),
        signal:AbortSignal.timeout(10000)
      })
      if(res.status>=400&&res.status<500)return {status:'MANUAL'}
      if(!res.ok||res.headers.get('content-type')?.includes('text/html'))return {status:'UNKNOWN'}
      return {status:'OK',body:await res.json()}
    }
    try{
      const first=await postWhisper()
      if(first.status!=='OK')return {value:first.status}
      if(first.body?.success===true)return {value:'REQUESTED'}
      if(first.body?.success===false&&typeof first.body?.continue==='string'&&first.body.continue){
        const second=await postWhisper(first.body.continue)
        if(second.status!=='OK')return {value:second.status}
        return {value:second.body?.success===true?'REQUESTED':'MANUAL'}
      }
      return {value:'MANUAL'}
    }catch{return {value:'UNKNOWN'}}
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
