import {expect,test,vi} from 'vitest'
import {Travel} from '../src/listing.js'
import { listing } from '../src/trade.js'
import {matchesDisplay} from '../src/confirm.js'
const offer=listing({id:'a',listing:{account:{name:'seller'},price:{amount:1,currency:'exalted'},hideout_token:'test'},item:{name:'A',typeLine:'Mask'}})
test('last displayed price, fee and seller must match exactly',()=>{
  const row={seller:'seller',price:'Asking Price: \n1×Exalted Orb\nFee:  8,149'}
  const check=(data:typeof row)=>matchesDisplay({...offer,fee:8149},'Exalted Orb',data)
  expect(check(row)).toBe(true)
  expect(check({...row,seller:'other'})).toBe(false)
  for(const value of ['11×Exalted Orb','1×Divine Orb','1×Exalted Orb\nFee: 3']){
    expect(check({...row,price:'Exact Price:\n'+value+'\nFee: 8,149'})).toBe(false)
  }
})
test.each([undefined,{...offer,seller:'other'},{...offer,price:{amount:2,currency:'exalted'}},{...offer,price:{amount:1,currency:'divine'}},{...offer,mods:['changed']},{...offer,travel:false}])('rechecks after confirmation: %j',async changed=>{
  const send=vi.fn()
  let current=offer
  const t=new Travel(async()=>current,async()=>{current=changed!;return true},send)
  expect(await t.teleport(offer,'focused')).not.toBe('REQUESTED')
  expect(send).not.toHaveBeenCalled()
})
test('cancelled or closed dialog cannot send',async()=>{
  const send=vi.fn()
  for(const confirm of [async()=>false,async()=>{throw Error()}]){
    expect(await new Travel(async()=>offer,confirm,send).teleport(offer,'focused')).toBe('CANCELLED')
  }
  expect(send).not.toHaveBeenCalled()
})
test('lost login after approval stops travel',async()=>{
  let signed=true
  const send=vi.fn()
  const t=new Travel(async()=>{if(!signed)throw Error('LOGIN_REQUIRED');return offer},async()=>{signed=false;return true},send)
  await expect(t.teleport(offer,'focused')).rejects.toThrow('LOGIN_REQUIRED')
  expect(send).not.toHaveBeenCalled()
})
test('concurrent and repeated calls do not reuse approval after timeout',async()=>{
  const send=vi.fn(async()=>{throw Error('timeout')})
  const confirm=vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
  const t=new Travel(async()=>offer,confirm,send)
  const attempt=t.teleport(offer,'focused')
  expect(await t.teleport(offer,'focused')).toBe('BUSY')
  expect(await attempt).toBe('UNKNOWN')
  expect(await t.teleport(offer,'focused')).toBe('CANCELLED')
  expect(send).toHaveBeenCalledTimes(1)
})
