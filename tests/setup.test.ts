import {afterEach,expect,test} from 'vitest'
import {spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'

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
