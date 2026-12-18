import {expect,test,vi,afterEach} from 'vitest'
import {Market} from '../src/market.js'
import {inTrade} from '../extension/trade.js'

afterEach(()=>vi.unstubAllGlobals())

test('rewritten URL still requires the exact displayed offer before a single click',async()=>{
  const button={innerText:'Travel to Hideout',click:vi.fn()}
  const price={innerText:'Asking Price: 1×Exalted Orb Fee: 12,771'}
  const row={
    querySelector:(selector:string)=>selector==='.right .price'?price:{innerText:seller},
    querySelectorAll:()=>[button]
  }
  vi.stubGlobal('location',new URL(prefix+'canonical'))
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'},
    querySelector:(selector:string)=>selector==='.row[data-id="abc"]'?row:null})
  vi.stubGlobal('MutationObserver',class {
    constructor(private notify:()=>void){}
    observe(){button.innerText='Teleporting!';this.notify()}
    disconnect(){}
  })
  const request={op:'travel',url:prefix+'original',currency:'Exalted Orb',
    item:{id:'abc',seller,price:{amount:1},fee:12770}}
  expect(await inTrade(request)).toEqual({value:'MANUAL'})
  expect(button.click).not.toHaveBeenCalled()
  price.innerText='Asking Price: 1×Exalted Orb Fee: 12,770'
  expect(await inTrade(request)).toEqual({value:'REQUESTED'})
  expect(button.click).toHaveBeenCalledTimes(1)
})
const league='Conquerors of Wraeclast'
const prefix='https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/'
const seller='merchant#1234'

async function fixture(ids:string[]){
  const travel=vi.fn(async()=>'REQUESTED')
  const confirm=vi.fn(async()=>true)
  const queries:any[]=[]
  const session={
    auth:async()=> 'SIGNED_IN', confirm,travel,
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
        listing:{account:{name:seller},fee:12770,price:{amount:1,currency:'exalted'},hideout_token:'test'}}]}
      throw Error('unexpected')
    }
  }
  const market=new Market(async()=>session)
  const page=await market.startSearch({league})
  return {market,ref:page.items[0].ref,queries,travel,confirm}
}
test('travel pins the selected listing to seller, base, price and iLvl before opening the page',async()=>{
  const {market,ref,queries,travel}=await fixture(['def','abc'])
  const result=await market.teleport(ref)
  expect(result).toEqual({status:'REQUESTED',url:prefix+'focused'})
  expect(queries[1].query).toMatchObject({
    status:{option:'securable'},type:'Solar Amulet',
    filters:{trade_filters:{filters:{account:{input:seller},price:{option:'exalted',min:1,max:1}}},
      type_filters:{filters:{ilvl:{min:79,max:79}}}}
  })
  expect(travel).toHaveBeenCalledWith(expect.objectContaining({id:'abc'}),prefix+'focused','Exalted Orb')
  expect(travel).toHaveBeenCalledTimes(1)
})
test('different listing from same seller is never selected',async()=>{
  const {market,ref,travel}=await fixture(['def'])
  expect((await market.teleport(ref)).status).toBe('MANUAL')
  expect(travel).not.toHaveBeenCalled()
})
test('rewritten search token is accepted only for the same league and matching row',async()=>{
  const querySelector=vi.fn((selector:string)=>selector==='.row[data-id="abc"]'?{}:null)
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'},querySelector})
  const request={op:'ready',url:prefix+'original',item:{id:'abc'}}
  vi.stubGlobal('location',new URL(prefix+'canonical'))
  expect(await inTrade(request)).toEqual({value:true})
  expect(querySelector).toHaveBeenCalledWith('.row[data-id="abc"]')
  vi.stubGlobal('location',new URL(prefix.replace('Conquerors%20of%20Wraeclast','Standard')+'canonical'))
  expect(await inTrade(request)).toEqual({value:false})
})
