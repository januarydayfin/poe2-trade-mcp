import {afterEach,expect,test} from 'vitest'
import {spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {Readable,Writable} from 'node:stream'
import {calcExpectedId,setup as runSetup} from '../scripts/setup.mjs'

const temps:string[]=[]
afterEach(()=>{for(const path of temps.splice(0))rmSync(path,{recursive:true,force:true})})
function fixture(){
  const home=mkdtempSync(join(realpathSync(tmpdir()),"PoE user's "))
  temps.push(home)
  const cwd=join(home,'project')
  for(const dir of ['scripts','extension','dist','bin'])mkdirSync(join(cwd,dir),{recursive:true})
  for(const file of ['setup.sh','scripts/setup.mjs','extension/manifest.json','package.json','package-lock.json']){
    if(existsSync(file))copyFileSync(file,join(cwd,file))
  }
  writeFileSync(join(cwd,'bin/npm'),'#!/bin/sh\necho "$*" >> calls\n',{mode:0o700})
  writeFileSync(join(cwd,'dist/native.js'),'console.log(process.env.POE2_EXTENSION_ID)')
  writeFileSync(join(cwd,'dist/main.js'),'')
  const id=createHash('sha256').update(join(cwd,'extension')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)))
  const run=(args:string[],input='')=>spawnSync('/bin/sh',['setup.sh',...args],{
    cwd,input,encoding:'utf8',timeout:10000,env:{HOME:home,PATH:join(cwd,'bin')+':'+process.env.PATH}
  })
  const config=join(cwd,'opencode.json')
  const manifest=join(home,'Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/local.poe2_trade.json')
  return {home,cwd,id,config,manifest,run}
}
const args=['brave','opencode']
test('concurrent config edit prevents browser registration',()=>{
  const {run,cwd,config,id,manifest,home}=fixture()
  writeFileSync(join(cwd,'bin/npm'),`#!/bin/sh\necho '{"other":true}' > opencode.json\n`)
  expect(run(args,`${id}\ny\n`).status).toBe(1)
  expect(existsSync(manifest)).toBe(false)
  expect(existsSync(join(home,'.poe2-trade-mcp/launchers/brave.sh'))).toBe(false)
  expect(json(config)).toEqual({other:true})
})
test('duplicate JSON keys rejected even when escaped',()=>{
  const {run,config,id,manifest}=fixture()
  const duplicate='{"mcp":{"servers":{"old":{}},"serv\\u0065rs":{}}}'
  writeFileSync(config,duplicate)
  expect(run(args,`${id}\ny\n`).status).toBe(1)
  expect(readFileSync(config,'utf8')).toBe(duplicate)
  expect(existsSync(manifest)).toBe(false)
})
test('a directory is not a compiled native host',()=>{
  const {run,cwd,id}=fixture()
  expect(run(args,`${id}\ny\n`).status).toBe(0)
  const path=join(cwd,'dist/native.js')
  rmSync(path)
  mkdirSync(path)
  expect(run(['--check',...args]).status).toBe(1)
})
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'))
test('installs, quotes paths safely, preserves neighbors and checks without writing',()=>{
  const {cwd,id,config,manifest,run}=fixture()
  writeFileSync(config,'{"mcp":{"servers":{"other":{"keep":true}}}}')
  expect(run(['--check',...args]).status).toBe(1)
  expect(existsSync(join(cwd,'calls'))).toBe(false)
  const install=run(args,`${id}\ny\n`)
  expect(install.status,install.stderr).toBe(0)
  expect(json(config).mcp.servers.other.keep).toBe(true)
  expect(json(config).mcp.servers['poe2-trade'].command[1]).toBe(join(cwd,'dist/main.js'))
  expect(json(manifest).allowed_origins).toEqual([`chrome-extension://${id}/`])
  expect(spawnSync(json(manifest).path,[],{encoding:'utf8'}).stdout.trim()).toBe(id)
  expect(run(args,`${id}\ny\n`).status).toBe(0)
  expect(readdirSync(cwd).filter(x=>x.startsWith('opencode.json.bak'))).toHaveLength(1)
  const before=readFileSync(join(cwd,'calls'),'utf8')
  expect(run(['--check',...args]).status).toBe(0)
  expect(readFileSync(join(cwd,'calls'),'utf8')).toBe(before)
  writeFileSync(json(manifest).path,'bad')
  expect(run(['--check',...args]).status).toBe(1)
})
test('bad IDs, declined changes and malformed JSON leave registration alone',()=>{
  const {config,manifest,run,id}=fixture()
  for(const input of ['junk\ny\n',`${id}\nn\n`,`${'a'.repeat(32)}\nn\ny\n`]){
    expect(run(args,input).status).toBe(1)
    expect(existsSync(manifest)).toBe(false)
  }
  writeFileSync(config,'{bad')
  expect(run(args,`${id}\ny\n`).status).toBe(1)
  expect(readFileSync(config,'utf8')).toBe('{bad')
  expect(existsSync(manifest)).toBe(false)
})
test.each([['chrome','claude-code','.mcp.json'],['edge','antigravity','.agents/mcp_config.json'],
  ['chromium','claude-desktop','../Library/Application Support/Claude/claude_desktop_config.json'],
  ['vivaldi','claude-code','.mcp.json']])('interactive %s + %s',(browser,client,path)=>{
  const {run,cwd,id}=fixture()
  const result=run([],`${browser}\n${client}\n${id}\ny\n`)
  expect(result.status,result.stderr).toBe(0)
  expect(json(join(cwd,path)).mcpServers['poe2-trade'].args[0]).toBe(join(cwd,'dist/main.js'))
  expect(run(['--check',browser,client]).status).toBe(0)
})

test('Windows unpacked extension ID normalizes lowercase drive letter and hashes UTF-16LE',()=>{
  expect(calcExpectedId('c:\\Users\\dev%1\\poe2\\extension','win32')).toBe('eghafdghmoeajfhpjbkdpchjmkckeadj')
})

test('Windows setup writes .cmd launcher, HKCU registry entry with localized reg query, and rolls back on failure',async()=>{
  const {home,cwd,config}=fixture()
  const regStore=join(home,'reg.json')
  writeFileSync(regStore,'{}')
  writeFileSync(join(cwd,'bin/cmd.exe'),`#!/bin/sh\nshift 3\nexec "$@"\n`,{mode:0o700})
  writeFileSync(join(cwd,'bin/npm.cmd'),`#!/bin/sh\necho "$*" >> calls\n`,{mode:0o700})
  writeFileSync(join(cwd,'bin/reg'),`#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs'
const store=${JSON.stringify(regStore)}
const db=JSON.parse(readFileSync(store,'utf8'))
const [op,key,...rest]=process.argv.slice(2)
if(op==='query'){
  if(!(key in db))process.exit(1)
  console.log('\\r\\n'+key+'\\r\\n    (По умолчанию)    REG_SZ    '+db[key]+'\\r\\n')
}else if(op==='add'){
  const d=rest.indexOf('/d')
  db[key]=rest[d+1]
  writeFileSync(store,JSON.stringify(db))
}else if(op==='delete'){
  delete db[key]
  writeFileSync(store,JSON.stringify(db))
}else process.exit(2)
`,{mode:0o700})

  const env={...process.env,HOME:home,APPDATA:join(home,'AppData/Roaming'),PATH:join(cwd,'bin')+':'+process.env.PATH}
  const execPath='C:\\Program Files\\nodejs%1\\node.exe'
  const id=calcExpectedId(join(cwd,'extension'),'win32')
  const regKey='HKCU\\SOFTWARE\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\local.poe2_trade'
  // Brave on Windows looks up Native Messaging hosts under Chromium/Chrome registry keys.
  const braveRegKeys=[
    regKey,
    'HKCU\\SOFTWARE\\Chromium\\NativeMessagingHosts\\local.poe2_trade',
    'HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\local.poe2_trade'
  ]
  const hostFile=join(home,'.poe2-trade-mcp/hosts/brave.json')
  const launcherFile=join(home,'.poe2-trade-mcp/launchers/brave.cmd')

  const invoke=(argv:string[],stdinText='')=>runSetup({
    argv,cwd,home,platform:'win32',execPath,env,
    stdin:Readable.from([stdinText]),
    stdout:new Writable({write(_c,_e,cb){cb()}})
  })

  await expect(invoke(['--check','brave','opencode'])).rejects.toThrow()
  await invoke(['brave','opencode'],`\ny\n`)

  for(const key of braveRegKeys) expect(json(regStore)[key]).toBe(hostFile)
  expect(json(hostFile)).toEqual({
    name:'local.poe2_trade',
    description:'PoE 2 Trade MCP',
    path:launcherFile,
    type:'stdio',
    allowed_origins:[`chrome-extension://${id}/`]
  })
  const cmdText=readFileSync(launcherFile,'utf8')
  expect(cmdText).toContain('@echo off\r\n')
  expect(cmdText).toContain(`set "POE2_EXTENSION_ID=${id}"\r\n`)
  expect(cmdText).toContain(`"C:\\Program Files\\nodejs%%1\\node.exe" "${join(cwd,'dist/native.js')}" %*\r\n`)
  expect(json(config).mcp.servers['poe2-trade'].command).toEqual([execPath,join(cwd,'dist/main.js')])

  // --check passes against localized Russian reg query output, fails if any registry key points elsewhere
  await invoke(['--check','brave','opencode'])
  const installed=json(regStore)
  for(const key of braveRegKeys){
    writeFileSync(regStore,JSON.stringify({...installed,[key]:'C:\\wrong.json'}))
    await expect(invoke(['--check','brave','opencode'])).rejects.toThrow()
  }

  // Concurrent config edit during confirm leaves registry and launcher untouched
  writeFileSync(regStore,'{}')
  rmSync(config,{force:true})
  rmSync(hostFile,{force:true})
  rmSync(launcherFile,{force:true})
  writeFileSync(join(cwd,'bin/npm.cmd'),`#!/bin/sh\necho '{"concurrent":true}' > "${config}"\n`,{mode:0o700})
  await expect(invoke(['brave','opencode'],`\ny\n`)).rejects.toThrow()
  for(const key of braveRegKeys) expect(json(regStore)[key]).toBeUndefined()
  expect(existsSync(launcherFile)).toBe(false)
  expect(json(config)).toEqual({concurrent:true})

  // Partial registry write failure rolls back earlier registry keys plus launcher, host manifest and client config
  writeFileSync(join(cwd,'bin/npm.cmd'),`#!/bin/sh\necho "$*" >> calls\n`,{mode:0o700})
  writeFileSync(regStore,JSON.stringify({[braveRegKeys[0]]:'C:\\previous.json'}))
  const failEnv={...env,FAIL_REG_KEY:braveRegKeys[1]}
  writeFileSync(join(cwd,'bin/reg'),`#!/usr/bin/env node
import {readFileSync,writeFileSync} from 'node:fs'
const store=${JSON.stringify(regStore)}
const db=JSON.parse(readFileSync(store,'utf8'))
const [op,key,...rest]=process.argv.slice(2)
if(op==='query'){
  if(!(key in db))process.exit(1)
  console.log('\\r\\n'+key+'\\r\\n    (По умолчанию)    REG_SZ    '+db[key]+'\\r\\n')
}else if(op==='add'){
  if(process.env.FAIL_REG_KEY===key)process.exit(1)
  const d=rest.indexOf('/d')
  db[key]=rest[d+1]
  writeFileSync(store,JSON.stringify(db))
}else if(op==='delete'){
  delete db[key]
  writeFileSync(store,JSON.stringify(db))
}else process.exit(2)
`,{mode:0o700})
  await expect(runSetup({
    argv:['brave','opencode'],cwd,home,platform:'win32',execPath,env:failEnv,
    stdin:Readable.from(['\ny\n']),stdout:new Writable({write(_c,_e,cb){cb()}})
  })).rejects.toThrow()
  expect(json(regStore)[braveRegKeys[0]]).toBe('C:\\previous.json')
  expect(json(regStore)[braveRegKeys[1]]).toBeUndefined()
  expect(json(regStore)[braveRegKeys[2]]).toBeUndefined()
  expect(existsSync(launcherFile)).toBe(false)
  expect(existsSync(hostFile)).toBe(false)
  expect(json(config)).toEqual({concurrent:true})

  // Vivaldi on Windows also looks up Native Messaging hosts under Chromium/Chrome registry keys
  writeFileSync(regStore,'{}')
  await invoke(['vivaldi','opencode'],`\ny\n`)
  const vivaldiHost=join(home,'.poe2-trade-mcp/hosts/vivaldi.json')
  for(const key of [
    'HKCU\\SOFTWARE\\Vivaldi\\NativeMessagingHosts\\local.poe2_trade',
    'HKCU\\SOFTWARE\\Chromium\\NativeMessagingHosts\\local.poe2_trade',
    'HKCU\\SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\local.poe2_trade'
  ]) expect(json(regStore)[key]).toBe(vivaldiHost)
  await invoke(['--check','vivaldi','opencode'])

  // Claude Desktop on Windows uses %APPDATA%/Claude/claude_desktop_config.json
  await invoke(['chrome','claude-desktop'],`\ny\n`)
  expect(json(join(home,'AppData/Roaming/Claude/claude_desktop_config.json')).mcpServers['poe2-trade'].command).toBe(execPath)
})
