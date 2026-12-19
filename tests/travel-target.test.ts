import {expect,test,vi,afterEach} from 'vitest'
import {Market} from '../src/market.js'
import {inTrade} from '../extension/trade.js'

afterEach(()=>vi.unstubAllGlobals())

const league='Conquerors of Wraeclast'
const prefix='https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/'
const seller='merchant#1234'

test('inTrade travel verifies fresh fetch JSON and posts hideout_token to /api/trade2/whisper without DOM scraping',async()=>{
  vi.stubGlobal('location',new URL('https://www.pathofexile.com/trade2/search/poe2'))
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'Logged in as exile'}})

  let liveListing:any={
    account:{name:seller},
    price:{amount:2,currency:'exalted'},
    fee:13323,
    hideout_token:'jwt.secret.token'
  }
  const calls:Array<{url:string,method:string,body?:any}>=[]
  const fetchMock=vi.fn(async(url:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):undefined
    calls.push({url,method:init?.method??'GET',body})
    if(url.startsWith('/api/trade2/fetch/')){
      return Response.json({result:[{id:'abc',listing:liveListing}]})
    }
    if(url==='/api/trade2/whisper'){
      return Response.json({success:true})
    }
    throw Error('unexpected url '+url)
  })
  vi.stubGlobal('fetch',fetchMock)

  const item={id:'abc',seller,price:{amount:2,currency:'exalted'},fee:13323}

  // Fee mismatch (+1 gold) blocks whisper completely
  liveListing.fee=13324
  expect(await inTrade({op:'travel',queryId:'focused_q',item})).toEqual({value:'MANUAL'})
  expect(calls.filter(c=>c.url==='/api/trade2/whisper')).toHaveLength(0)

  // Price amount mismatch blocks whisper completely
  liveListing={...liveListing,fee:13323,price:{amount:3,currency:'exalted'}}
  expect(await inTrade({op:'travel',queryId:'focused_q',item})).toEqual({value:'MANUAL'})
  expect(calls.filter(c=>c.url==='/api/trade2/whisper')).toHaveLength(0)

  // Seller mismatch blocks whisper completely
  liveListing={...liveListing,price:{amount:2,currency:'exalted'},account:{name:'other#9999'}}
  expect(await inTrade({op:'travel',queryId:'focused_q',item})).toEqual({value:'MANUAL'})
  expect(calls.filter(c=>c.url==='/api/trade2/whisper')).toHaveLength(0)

  // Invalid queryId path traversal is rejected before fetch
  expect(await inTrade({op:'travel',queryId:'../whisper',item})).toEqual({value:'MANUAL'})

  // Exact match sends POST /api/trade2/whisper with fresh hideout_token and never leaks token
  liveListing={...liveListing,account:{name:seller}}
  const ok=await inTrade({op:'travel',queryId:'focused_q',item})
  expect(ok).toEqual({value:'REQUESTED'})
  expect(JSON.stringify(ok)).not.toContain('jwt.secret.token')
  const whispers=calls.filter(c=>c.url==='/api/trade2/whisper')
  expect(whispers).toEqual([{url:'/api/trade2/whisper',method:'POST',body:{token:'jwt.secret.token'}}])
})

test('inTrade travel completes two-step in_demand continue handshake and distinguishes 4xx vs 5xx',async()=>{
  vi.stubGlobal('location',new URL('https://www.pathofexile.com/trade2/search/poe2'))
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'}})

  const item={id:'abc',seller,price:{amount:1,currency:'exalted'},fee:8865}
  const fetchRow=()=>Response.json({
    result:[{id:'abc',listing:{account:{name:seller},price:{amount:1,currency:'exalted'},fee:8865,hideout_token:'tok_1'}}]
  })

  // 1) Two-step in_demand flow: {success:false, continue:'cont_9'} -> second POST with {token, continue}
  const bodies:any[]=[]
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
    if(url.startsWith('/api/trade2/fetch/'))return fetchRow()
    const body=JSON.parse(String(init?.body))
    bodies.push(body)
    return body.continue
      ? Response.json({success:true})
      : Response.json({success:false,continue:'cont_9'})
  }))
  expect(await inTrade({op:'travel',queryId:'q1',item})).toEqual({value:'REQUESTED'})
  expect(bodies).toEqual([
    {token:'tok_1'},
    {token:'tok_1',continue:'cont_9'}
  ])

  // 2) HTTP 400 (e.g. character not in-game or listing invalidated) -> MANUAL
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url.startsWith('/api/trade2/fetch/'))return fetchRow()
    return new Response(JSON.stringify({error:{code:1,message:'Must be in game'}}),{status:400})
  }))
  expect(await inTrade({op:'travel',queryId:'q1',item})).toEqual({value:'MANUAL'})

  // 3) HTTP 502 / network uncertainty after POST -> UNKNOWN (never auto-retry)
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url.startsWith('/api/trade2/fetch/'))return fetchRow()
    return new Response('gateway timeout',{status:502})
  }))
  expect(await inTrade({op:'travel',queryId:'q1',item})).toEqual({value:'UNKNOWN'})
})

async function fixture(ids:string[]){
  const travel=vi.fn(async()=>'REQUESTED' as const)
  const confirm=vi.fn(async()=>true)
  const queries:any[]=[]
  const session={
    auth:async()=>'SIGNED_IN',confirm,travel,
    async request(path:string,body:any){
      if(path==='data/leagues')return {result:[{realm:'poe2',id:league}]}
      if(path==='data/filters')return {result:[{id:'trade_filters',filters:[
        {id:'price',minMax:true,option:{options:[{id:'exalted',text:'Exalted Orb'}]}},
        {id:'account',input:true}
      ]}]}
      if(path==='data/stats')return {result:[]}
      if(path.startsWith('search/')){
        expect(path).toBe('search/poe2/Conquerors%20of%20Wraeclast')
        queries.push(body)
        return queries.length===1?{id:'original',result:['abc']}:{id:'focused',result:ids}
      }
      if(path.startsWith('fetch/'))return {result:[{id:'abc',item:{name:'Blood Clasp',typeLine:'Solar Amulet',ilvl:79},
        listing:{account:{name:seller},fee:12770,price:{amount:1,currency:'exalted'},hideout_token:'present'}}]}
      throw Error('unexpected')
    }
  }
  const market=new Market(async()=>session)
  const page=await market.startSearch({league})
  return {market,ref:page.items[0].ref,queries,travel,confirm}
}

test('market teleport passes focused queryId when matched and falls back to original queryId for bulk sellers',async()=>{
  const first=await fixture(['def','abc'])
  expect(await first.market.teleport(first.ref)).toEqual({status:'REQUESTED',url:prefix+'focused'})
  expect(first.travel).toHaveBeenCalledWith(expect.objectContaining({id:'abc'}),prefix+'focused','Exalted Orb','focused')

  // Bulk seller with >100 items where focused search omits 'abc' still teleports via original queryId
  const bulk=await fixture(['def'])
  expect(await bulk.market.teleport(bulk.ref)).toEqual({status:'REQUESTED',url:prefix+'original'})
  expect(bulk.travel).toHaveBeenCalledWith(expect.objectContaining({id:'abc'}),prefix+'original','Exalted Orb','original')
})
