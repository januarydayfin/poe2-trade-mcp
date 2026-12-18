import {expect,test} from 'vitest'
import {Results} from '../src/results.js'
const items=[null,0,67,67].map((n,i)=>({id:String(i),values:n===null?{}:{accuracy:n}}))
test('immutable references and pages, real zero before missing',()=>{
  const r=new Results()
  const a=r.save(items,{field:'accuracy',direction:'desc'},[],4)
  expect(a.items).toHaveLength(3)
  expect(a.items.map(i=>i.values.accuracy)).toEqual([67,67,0])
  expect(r.getPage(a.searchId,2).items[0].values.accuracy).toBeUndefined()
  expect(r.getPage(a.searchId,1)).toEqual(a)
  expect(r.getPage(a.searchId,2).hasNext).toBe(false)
  const b=r.save([...items].reverse(),{field:'accuracy',direction:'asc'},[],10)
  expect(b.items[0].values.accuracy).toBe(0)
  expect(b.sortScope).toBe('loaded')
  expect(r.getItem(a.items[0].ref).id).toBe('2')
  expect(()=>r.getPage('expired',1)).toThrow('EXPIRED')
})
test('preference ranks without excluding',()=>{
  const p=new Results().save(items,undefined,[{id:'accuracy',min:1}],4)
  expect(p.items[0].values.accuracy).toBe(67)
  expect(p.hasNext).toBe(true)
})
test('next batch preserves earlier refs, including when sellers disappear',async()=>{
  const r=new Results()
  const first=r.save(items.slice(0,3),undefined,[],9)
  r.append(first.searchId,items.slice(3))
  expect(r.getPage(first.searchId,1).items).toEqual(first.items)
  expect(r.getPage(first.searchId,2).items[0].id).toBe('3')
})
test('mixed currency price follows server order',()=>{
  const mixed=[{price:{amount:10,currency:'exalted'},values:{price:10}},{price:{amount:1,currency:'divine'},values:{price:1}}]
  expect(new Results().save(mixed,{field:'price',direction:'asc'},[],2).items[0].price.currency).toBe('exalted')
})
test('two separately ranked batches never claim global sorting',()=>{
  const r=new Results()
  const p=r.save(items.slice(0,2),{field:'accuracy',direction:'desc'},[],4)
  r.append(p.searchId,items.slice(2))
  expect(r.getPage(p.searchId,1).sortScope).toBe('batch')
})
