import {expect,test,vi,afterEach} from 'vitest'
import {frames,pack,resolveSocketPath} from '../src/protocol.js'
import {inTrade} from '../extension/trade.js'
afterEach(()=>vi.unstubAllGlobals())
test('resolveSocketPath uses Unix socket on macOS and ASCII user-scoped Named Pipe on Windows',()=>{
  expect(resolveSocketPath('darwin','/Users/alice')).toBe('/Users/alice/.poe2-trade-mcp/chrome.sock')
  const winUpper=resolveSocketPath('win32','C:\\Users\\Алиса Иванова')
  const winLower=resolveSocketPath('win32','c:\\Users\\Алиса Иванова')
  const winOther=resolveSocketPath('win32','C:\\Users\\Bob')
  expect(winUpper).toMatch(/^\\\\\.\\pipe\\poe2-trade-mcp-[a-f0-9]{16}$/)
  expect(winLower).toBe(winUpper)
  expect(winOther).not.toBe(winUpper)
})
test('native frames tolerate split UTF-8 and multiple messages',()=>{
  const messages=[]
  const push=frames(x=>messages.push(x))
  const frame=pack({name:'шлем'})
  push(frame.subarray(0,2))
  push(frame.subarray(2,15))
  push(Buffer.concat([frame.subarray(15),pack({ok:true})]))
  expect(messages).toEqual([{name:'шлем'},{ok:true}])
  expect(()=>push(Buffer.from([255,255,255,255]))).toThrow()
})
test('extension accepts read operations only and strips tokens',async()=>{
  vi.stubGlobal('location',{origin:'https://www.pathofexile.com',pathname:'/trade2/search/poe2/Standard'})
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'}})
  const fetch=vi.fn(async()=>Response.json({result:[{listing:{hideout_token:'secret',whisper_token:'secret'}}]}))
  vi.stubGlobal('fetch',fetch)
  for(const path of ['whisper','data/../whisper','https://example.org','search/poe2/..']){
    expect(await inTrade({op:'read',path})).toEqual({error:'INVALID_PATH'})
  }
  expect(fetch).not.toHaveBeenCalled()
  const reply=await inTrade({op:'read',path:'fetch/abc?query=q&realm=poe2'})
  expect(JSON.stringify(reply)).not.toContain('secret')
  expect(reply.value.result[0].listing.hideout_token).toBe('present')
})
test('travel blocks whisper if repriced in fresh fetch JSON',async()=>{
  vi.stubGlobal('location',new URL('https://www.pathofexile.com/trade2/search/poe2/Standard/query'))
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'}})
  const fetch=vi.fn(async()=>Response.json({
    result:[{id:'abc',listing:{account:{name:'seller'},price:{amount:2,currency:'exalted'},hideout_token:'tok'}}]
  }))
  vi.stubGlobal('fetch',fetch)
  expect(await inTrade({op:'travel',queryId:'query',item:{id:'abc',seller:'seller',price:{amount:1,currency:'exalted'}}})).toEqual({value:'MANUAL'})
  expect(fetch).toHaveBeenCalledTimes(1)
})
test('readiness check does not click or send anything',async()=>{
  const url='https://www.pathofexile.com/trade2/search/poe2/Standard/query'
  vi.stubGlobal('location',new URL(url))
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'LOG OUT'},querySelector:()=>({})})
  expect(await inTrade({op:'ready',url,item:{id:'abc'}})).toEqual({value:true})
})
