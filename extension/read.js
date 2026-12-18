// Chrome executes this function in an isolated world; it cannot use module bindings.
export async function readOne() {
  const match = /^\/trade2\/search\/poe2\/([^/]+)/.exec(location.pathname)
  if (location.origin !== 'https://www.pathofexile.com' || !match) return {status:'OPEN_TRADE'}
  const text = document.title + '\n' + document.body.innerText.slice(0,500)
  if (/just a moment|один момент|security verification|verify you are human/i.test(text)) {
    return {status:'CHALLENGE'}
  }
  if (!/LOG OUT|Logged in as/i.test(text)) return {status:'LOGIN_REQUIRED'}
  const request = async (path,body) => {
    const response = await fetch('/api/trade2/'+path,{
      method:body?'POST':'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},
      body:body?JSON.stringify(body):undefined
    })
    if (response.status === 429) throw 'RATE_LIMITED'
    if (response.status === 401) throw 'LOGIN_REQUIRED'
    if (response.headers.get('content-type')?.includes('text/html')) throw 'CHALLENGE'
    if (!response.ok) throw `HTTP_${response.status}`
    return response.json()
  }
  try {
    const league = decodeURIComponent(match[1])
    if (!league || league === '.' || league === '..') return {status:'OPEN_TRADE'}
    const search = await request('search/poe2/'+encodeURIComponent(league),{
      query:{status:{option:'any'},stats:[{type:'and',filters:[]}],filters:{
        type_filters:{filters:{category:{option:'armour.helmet'}}},
        req_filters:{filters:{lvl:{max:45}}},
        trade_filters:{filters:{price:{option:'exalted',max:1}}}
      }},sort:{price:'asc'}
    })
    if (!Array.isArray(search?.result)) return {status:'SCHEMA_CHANGED'}
    if (!search.result.length) return {status:'EMPTY'}
    const [id] = search.result
    if (typeof id !== 'string' || !/^[a-f0-9]+$/.test(id) ||
        typeof search.id !== 'string' || !/^[\w-]+$/.test(search.id)) return {status:'SCHEMA_CHANGED'}
    const details = await request(`fetch/${id}?query=${search.id}&realm=poe2`)
    const row = details?.result?.[0]
    if (!row) return {status:'MISSING'}
    const price = row.listing?.price
    if (row.id !== id || typeof row.item?.name !== 'string' || typeof row.item?.typeLine !== 'string' ||
        !Number.isFinite(price?.amount) || price.currency !== 'exalted') return {status:'SCHEMA_CHANGED'}
    return {status:'OK',league,name:row.item.name,base:row.item.typeLine,price:price.amount,currency:price.currency}
  } catch (error) {
    return {status:typeof error === 'string' ? error : 'NETWORK_ERROR'}
  }
}
