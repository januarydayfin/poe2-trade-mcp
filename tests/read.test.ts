import { expect, test } from 'vitest'
import { classify, lock, gate, requestGate } from '../src/browser.js'
import { listing } from '../src/trade.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'

test('detects login and challenge even on 200', () => {
  for(const [status,text,result] of [
    [200,'Log In','LOGIN_REQUIRED'], [200,'Just a moment...','CHALLENGE'],
    [0,'','NETWORK_ERROR'],[429,'','RATE_LIMITED'],[200,'LOG OUT','SIGNED_IN'],
    [200,'','SCHEMA_CHANGED'],[200,'Один момент…\nCloudflare','CHALLENGE'],
    [200,'Sign In','LOGIN_REQUIRED'],[200,'Войти','LOGIN_REQUIRED']
  ] as const) expect(classify({status,text})).toBe(result)
})
test('second owner cannot take profile',async()=>{
  const dir=await mkdtemp(`${tmpdir()}/trade-`)
  const release=await lock(dir)
  try { await expect(lock(dir)).rejects.toMatchObject({code:'PROFILE_BUSY'}) }
  finally {await release();await rm(dir,{recursive:true})}
})
test('retry delay prevents another request',()=>{
  const check=gate()
  check(30)
  expect(()=>check()).toThrow('RATE_LIMITED')
})
test('new sessions share backoff within process',()=>{
  requestGate()(60)
  expect(()=>requestGate()()).toThrow('RATE_LIMITED')
})
test('multi-value modifier never becomes a scalar zero',()=>{
  const result=listing({id:'1',listing:{account:{name:'seller'}},item:{name:'',typeLine:'Mask',explicitMods:[
    {hash:'stat.explicit.damage',description:'Adds 0 to 50 Physical Damage'},
    {hash:'stat.explicit.life',description:'+0 to maximum Life'}
  ]}})
  expect(result.values['explicit.damage']).toBeUndefined()
  expect(result.values['explicit.life']).toBe(0)
})
test('listing only exposes public details and preserves zero',()=>{
  const item=listing({id:'a',listing:{account:{name:'seller'},hideout_token:'private',fee:0,price:{amount:1,currency:'exalted'}},item:{name:'Helm',typeLine:'Mask',requirements:[{name:'Level',values:[['45',0]]}]}})
  expect(item).toMatchObject({fee:0,requirements:{Level:'45'},travel:true})
  expect(JSON.stringify(item)).not.toContain('private')
  expect(()=>listing({token:'private'})).toThrow('SCHEMA_CHANGED')
})
