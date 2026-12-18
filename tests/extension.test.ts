import {test,expect,vi,afterEach} from 'vitest'
import {readOne} from '../extension/read.js'
afterEach(()=>vi.unstubAllGlobals())
function tab(text='LOG OUT',origin='https://www.pathofexile.com'){
  vi.stubGlobal('location',{origin,pathname:'/trade2/search/poe2/My%20League'})
  vi.stubGlobal('document',{title:'Trade',body:{innerText:text}})
}
test('unrelated tab, challenge and login never trigger requests',async()=>{
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  tab('LOG OUT','https://example.com')
  expect((await readOne()).status).toBe('OPEN_TRADE')
  tab('Cloudflare security verification')
  expect((await readOne()).status).toBe('CHALLENGE')
  tab('Log In')
  expect((await readOne()).status).toBe('LOGIN_REQUIRED')
  expect(fetch).not.toHaveBeenCalled()
})
test('only one item, no tokens, account or arbitrary fields returned',async()=>{
  tab()
  const fetch=vi.fn().mockResolvedValueOnce(Response.json({id:'query',result:['abc','def']}))
    .mockResolvedValueOnce(Response.json({result:[{id:'abc',item:{name:'A',typeLine:'Mask'},
      listing:{hideout_token:'secret',account:{name:'private'},price:{amount:1,currency:'exalted'}}}]}))
  vi.stubGlobal('fetch',fetch)
  expect(await readOne()).toEqual({status:'OK',league:'My League',name:'A',base:'Mask',price:1,currency:'exalted'})
  expect(fetch.mock.calls[1][0]).toBe('/api/trade2/fetch/abc?query=query&realm=poe2')
  expect(fetch).toHaveBeenCalledTimes(2)
})
test('rate limit and HTML challenge stop immediately',async()=>{
  tab()
  const fetch=vi.fn().mockResolvedValueOnce(new Response('',{status:429}))
    .mockResolvedValueOnce(new Response('<html>Challenge</html>',{headers:{'Content-Type':'text/html'}}))
  vi.stubGlobal('fetch',fetch)
  expect((await readOne()).status).toBe('RATE_LIMITED')
  expect((await readOne()).status).toBe('CHALLENGE')
  expect(fetch).toHaveBeenCalledTimes(2)
})
