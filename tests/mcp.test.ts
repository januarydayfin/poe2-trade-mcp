import {test,expect} from 'vitest'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
test('stdio discovery and invalid calls do not open browser',async()=>{
  const client=new Client({name:'offline',version:'1'})
  const transport=new StdioClientTransport({command:process.execPath,args:['dist/main.js']})
  const errors:unknown[]=[]
  client.onerror=e=>errors.push(e)
  try{
    await client.connect(transport)
    expect((await client.listTools()).tools.map(t=>t.name).sort()).toEqual(['check_auth','check_listing','get_currencies','get_filters','get_item','get_leagues','get_page','search_items','teleport'])
    const ref='76c18b40-f40b-4018-bb06-e407a1e42788'
    for(const args of [{ref,confirmed:true},{ref,url:'https://example.com'}]){
      const r=await client.callTool({name:'teleport',arguments:args})
      expect(r.isError).toBe(true)
      expect(JSON.stringify(r)).toMatch(/unrecognized|additional properties/i)
      expect(JSON.stringify(r)).not.toContain('hideout_token')
    }
    expect(errors).toEqual([])
  }finally{await client.close()}
})
