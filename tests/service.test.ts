import {test,expect} from 'vitest'
import {Market} from '../src/market.js'
const ids=Array.from({length:13},(_,i)=>String(i))
const session={
  auth:async()=> 'SIGNED_IN',
  async request(path:string){
    if(path==='data/leagues')return {result:[{realm:'poe2',id:'Standard'}]}
    if(path.startsWith('data/'))return {result:[]}
    if(path.startsWith('search/'))return {id:'query',result:ids,total:40}
    if(path.startsWith('fetch/'))return {result:path.split('/')[1].split('?')[0].split(',').map(id=>({
      id,listing:{account:{name:'merchant'},hideout_token:'secret'},item:{typeLine:'Mask',name:id}
    }))}
    throw Error('unexpected')
  }
}
test('market keeps identity across batches and does not expose action secrets',async()=>{
  const market=new Market(async()=>session)
  const first=await market.startSearch({league:'Standard'})
  expect(first.items).toHaveLength(3)
  expect(JSON.stringify(first)).not.toContain('secret')
  const end=await market.getPage(first.searchId,5)
  expect(end.items.map(i=>i.id)).toEqual(['12'])
  expect(end.hasNext).toBe(false)
  expect(market.getItem(first.items[0].ref).seller).toBe('merchant')
  expect((await market.checkListing(first.items[0].ref)).status).toBe('MANUAL')
})
