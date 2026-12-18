import { expect, test } from 'vitest'
import { compile } from '../src/query.js'
import { catalog } from '../src/catalog.js'

const data=catalog([{id:'League',realm:'poe2'}],[
  {id:'type_filters',filters:[{id:'category',option:{options:['armour.helmet','map','gem'].map(id=>({id,text:id}))}}]},
  {id:'req_filters',filters:[{id:'lvl',minMax:{}}]},
  {id:'map_filters',filters:[{id:'map_tier',minMax:{}}]},
  {id:'misc_filters',filters:[{id:'gem_level',minMax:{}}]},
  {id:'trade_filters',filters:[{id:'price',minMax:{},option:{options:[{id:'exalted',text:'Exalted Orb'}]}}]}
],[{entries:[{id:'pseudo.life',text:'Life'}]}])
const input={league:'League',filters:{category:{option:'armour.helmet'},lvl:{max:45},price:{min:0,max:1,option:'exalted'}}}
test('required level is distinct from item level; currency preserved',()=>{
  const q=compile({...input,preferred:[{id:'pseudo.life',min:10}]},data)
  expect(q.query.filters.req_filters.filters.lvl.max).toBe(45)
  expect(q.query.filters.type_filters.filters.ilvl).toBeUndefined()
  expect(q.query.filters.trade_filters.filters.price).toEqual(input.filters.price)
  expect(q.query.stats[0].filters).toEqual([])
})
test('unknown sorting cannot fall back to price',()=>{
  expect(()=>compile({...input,sort:{field:'nonexistent',direction:'desc'}},data)).toThrow('UNKNOWN_SORT')
})
test.each([['gem','gem_level'],['map','map_tier']])('special filters for %s',(category,key)=>{
  expect(JSON.stringify(compile({league:'League',filters:{category:{option:category},[key]:{min:1}}},data))).toContain(key)
})
test.each([[{lvl:{min:2,max:1}},'INVALID_RANGE'],[{unknown:{max:1}},'UNKNOWN_FILTER'],[{...input.filters,map_tier:{min:1}},'INCOMPATIBLE']])('rejects %j',(filters,error)=>{
  expect(()=>compile({league:'League',filters},data)).toThrow(error)
})
