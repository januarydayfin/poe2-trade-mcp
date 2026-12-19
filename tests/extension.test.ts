import {test,expect,vi,afterEach} from 'vitest'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {inflateSync} from 'node:zlib'
import {inTrade} from '../extension/trade.js'

const TRADE_URL='https://www.pathofexile.com/trade2/search/poe2'
const ACTIVE_ICONS={16:'icons/active-16.png',32:'icons/active-32.png',48:'icons/active-48.png',128:'icons/active-128.png'}
const INACTIVE_ICONS={16:'icons/inactive-16.png',32:'icons/inactive-32.png',48:'icons/inactive-48.png',128:'icons/inactive-128.png'}

afterEach(()=>{
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

function makeEvent(){
  const listeners:Function[]=[]
  return {
    addListener:(fn:Function)=>{listeners.push(fn)},
    removeListener:(fn:Function)=>{const i=listeners.indexOf(fn);if(i>=0)listeners.splice(i,1)},
    emit:(...args:unknown[])=>listeners.map(fn=>fn(...args))
  }
}

test('inTrade accepts root /trade2/search/poe2 URL and rejects non-trade prefixes',async()=>{
  vi.stubGlobal('document',{title:'Trade',body:{innerText:'Logged in as exile'}})
  vi.stubGlobal('location',{origin:'https://www.pathofexile.com',pathname:'/trade2/search/poe2'})
  expect(await inTrade({op:'auth'})).toEqual({value:'SIGNED_IN'})

  vi.stubGlobal('location',{origin:'https://www.pathofexile.com',pathname:'/trade2/search/poe20'})
  expect(await inTrade({op:'auth'})).toEqual({error:'OPEN_TRADE'})
})

test('worker syncs colored/grayscale icons and auto-disconnects when bound tab leaves Trade',async()=>{
  vi.useFakeTimers()
  const onMessage=makeEvent()
  const onRemoved=makeEvent()
  const onUpdated=makeEvent()
  const onStartup=makeEvent()
  const onInstalled=makeEvent()
  const makePort=()=>({
    disconnect:vi.fn(),postMessage:vi.fn(),
    onDisconnect:makeEvent(),onMessage:makeEvent()
  })
  const ports:ReturnType<typeof makePort>[]=[]
  const tabs=new Map<number,{id:number,windowId:number,url?:string}>([
    [7,{id:7,windowId:1,url:TRADE_URL}],
    [8,{id:8,windowId:1,url:'https://example.com'}]
  ])
  const setIcon=vi.fn(async()=>{})
  const setBadgeText=vi.fn(async()=>{})
  const sendMessage=vi.fn(async()=>{})
  const connectNative=vi.fn(()=>{const p=makePort();ports.push(p);return p})

  vi.stubGlobal('chrome',{
    action:{setIcon,setBadgeText},
    tabs:{
      onRemoved,onUpdated,
      get:vi.fn(async(id:number)=>{const t=tabs.get(id);if(!t)throw Error('no tab');return t}),
      update:vi.fn(async(id:number,patch:{url?:string,active?:boolean})=>{
        const t=tabs.get(id)!
        Object.assign(t,patch)
        return t
      })
    },
    scripting:{executeScript:vi.fn(async({args}:{args:any[]})=>([{result:{value:args[0]?.op==='travel'?'REQUESTED':true}}]))},
    runtime:{
      onMessage,onStartup,onInstalled,connectNative,sendMessage,
      getURL:(p:string)=>`chrome-extension://test/${p}`,
      lastError:undefined
    }
  })

  await import('../extension/worker.js')
  const callPopup=(msg:object)=>new Promise<any>(resolve=>{
    onMessage.emit(msg,{url:'chrome-extension://test/popup.html'},resolve)
  })

  onStartup.emit()
  expect(setIcon).toHaveBeenCalledWith({path:INACTIVE_ICONS})
  expect(setBadgeText).toHaveBeenCalledWith({text:''})
  setIcon.mockClear()

  // Refuses to connect non-Trade tab
  expect(await callPopup({op:'connect',tabId:8})).toMatchObject({connected:false})
  expect(connectNative).not.toHaveBeenCalled()
  expect(setIcon).not.toHaveBeenCalledWith({path:ACTIVE_ICONS})

  // Connects root Trade tab -> colored icon
  const pending=callPopup({op:'connect',tabId:7})
  await vi.advanceTimersByTimeAsync(500)
  expect(await pending).toEqual({connected:true,tabId:7})
  expect(connectNative).toHaveBeenCalledWith('local.poe2_trade')
  expect(setIcon).toHaveBeenLastCalledWith({path:ACTIVE_ICONS})
  expect(await callPopup({op:'status'})).toEqual({connected:true,tabId:7})

  const port=ports[0]
  // Travel from root /trade2/search/poe2 tab executes direct whisper without navigating the tab
  const item={id:'abc',name:'Blood Clasp',base:'Solar Amulet',seller:'merchant',price:{amount:1,currency:'exalted'},fee:100}
  port.onMessage.emit({id:1,request:{op:'confirm',item}})
  await vi.advanceTimersByTimeAsync(10)
  const ticket=port.postMessage.mock.calls[0][0].reply.value
  expect(typeof ticket).toBe('string')

  port.onMessage.emit({id:2,request:{op:'travel',ticket,item,queryId:'focused'}})
  await vi.advanceTimersByTimeAsync(10)
  expect(tabs.get(7)!.url).toBe(TRADE_URL)
  expect(port.postMessage).toHaveBeenLastCalledWith({id:2,reply:{value:'REQUESTED'}})

  // Replaying consumed ticket is rejected without running content script
  port.onMessage.emit({id:3,request:{op:'travel',ticket,item,queryId:'focused'}})
  await vi.advanceTimersByTimeAsync(10)
  expect(port.postMessage).toHaveBeenLastCalledWith({id:3,reply:{value:'MANUAL'}})

  // Cross-origin navigation strips tab.url under activeTab -> auto-disconnects & restores grayscale icon
  tabs.get(7)!.url=undefined
  onUpdated.emit(7,{status:'complete'},tabs.get(7))
  expect(port.disconnect).toHaveBeenCalledTimes(1)
  expect(setIcon).toHaveBeenLastCalledWith({path:INACTIVE_ICONS})
  expect(sendMessage).toHaveBeenCalledWith({op:'state',connected:false})
  expect(await callPopup({op:'status'})).toEqual({connected:false})

  // Immediate native host failure keeps grayscale icon even after timer elapses
  tabs.get(7)!.url=TRADE_URL
  setIcon.mockClear()
  const failedConnect=callPopup({op:'connect',tabId:7})
  await vi.advanceTimersByTimeAsync(10)
  ports[1].onDisconnect.emit()
  expect(await failedConnect).toEqual({connected:false,error:'NATIVE_HOST'})
  await vi.advanceTimersByTimeAsync(500)
  expect(setIcon).not.toHaveBeenCalledWith({path:ACTIVE_ICONS})
})

test('popup switch reflects real connection state and Open Market opens or focuses Trade',async()=>{
  const runtimeMessage=makeEvent()
  const toggle={checked:false,disabled:false,onchange:null as null|(()=>Promise<void>)}
  const openBtn={disabled:false,onclick:null as null|(()=>Promise<void>)}
  const statusOut={textContent:''}
  const iconImg={dataset:{} as Record<string,string>}
  vi.stubGlobal('document',{
    querySelector:(sel:string)=>{
      if(sel==='#toggle')return toggle
      if(sel==='#open-market')return openBtn
      if(sel==='output'||sel==='#status')return statusOut
      if(sel==='#brand-icon')return iconImg
      return null
    }
  })

  let activeTab={id:3,windowId:10,url:'https://news.ycombinator.com'}
  let workerState:{connected:boolean,tabId?:number}={connected:false}
  let failNative=false

  const createTab=vi.fn(async({url}:{url:string})=>({id:9,windowId:10,url}))
  const updateTab=vi.fn(async(id:number,patch:object)=>({id,windowId:10,...patch}))
  const updateWindow=vi.fn(async()=>{})
  const sendMessage=vi.fn(async(msg:{op:string,tabId?:number})=>{
    if(msg.op==='status')return workerState
    if(msg.op==='connect'){
      if(failNative)return {connected:false}
      workerState={connected:true,tabId:msg.tabId}
      return workerState
    }
    if(msg.op==='disconnect'){
      workerState={connected:false}
      return workerState
    }
    throw Error('unexpected op '+msg.op)
  })
  vi.stubGlobal('window',{close:vi.fn()})
  vi.stubGlobal('chrome',{
    tabs:{
      query:vi.fn(async()=>[activeTab]),
      create:createTab,
      update:updateTab,
      get:vi.fn(async(id:number)=>({id,windowId:10,url:TRADE_URL}))
    },
    windows:{update:updateWindow},
    runtime:{sendMessage,onMessage:runtimeMessage}
  })

  await import('../extension/popup.js')
  await Promise.resolve()
  await Promise.resolve()
  expect(toggle.checked).toBe(false)

  // Flipping ON while on non-Trade tab snaps back to OFF without calling connect
  toggle.checked=true
  await toggle.onchange!()
  expect(toggle.checked).toBe(false)
  expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({op:'connect'}))

  // Clicking "Открыть рынок" while disconnected opens the canonical Trade URL
  await openBtn.onclick!()
  expect(createTab).toHaveBeenCalledWith({url:TRADE_URL})

  // On a Trade tab, failed Native Messaging rolls switch back to OFF
  activeTab={id:9,windowId:10,url:TRADE_URL}
  failNative=true
  toggle.checked=true
  await toggle.onchange!()
  expect(toggle.checked).toBe(false)

  // Successful connection keeps switch ON
  failNative=false
  toggle.checked=true
  await toggle.onchange!()
  expect(toggle.checked).toBe(true)

  // When already connected, "Открыть рынок" focuses the connected Trade tab instead of duplicating
  activeTab={id:3,windowId:10,url:'https://example.com'}
  createTab.mockClear()
  await openBtn.onclick!()
  expect(createTab).not.toHaveBeenCalled()
  expect(updateTab).toHaveBeenCalledWith(9,{active:true})

  // Background disconnect message flips switch OFF immediately
  runtimeMessage.emit({op:'state',connected:false})
  expect(toggle.checked).toBe(false)
})

function decodePngRgba(filePath:string){
  const buf=readFileSync(filePath)
  expect(buf.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a')
  let offset=8,width=0,height=0,colorType=0,bitDepth=0
  const idat:Buffer[]=[]
  while(offset<buf.length){
    const len=buf.readUInt32BE(offset)
    const type=buf.subarray(offset+4,offset+8).toString('ascii')
    const data=buf.subarray(offset+8,offset+8+len)
    if(type==='IHDR'){
      width=data.readUInt32BE(0)
      height=data.readUInt32BE(4)
      bitDepth=data[8]
      colorType=data[9]
    }else if(type==='IDAT'){
      idat.push(data)
    }
    offset+=12+len
  }
  expect([bitDepth,colorType]).toEqual([8,6])
  const raw=inflateSync(Buffer.concat(idat))
  const stride=width*4
  const out=Buffer.alloc(width*height*4)
  const paeth=(a:number,b:number,c:number)=>{
    const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c)
    return pa<=pb&&pa<=pc?a:pb<=pc?b:c
  }
  for(let y=0;y<height;y++){
    const filter=raw[y*(stride+1)]
    const src=y*(stride+1)+1
    const dst=y*stride
    for(let i=0;i<stride;i++){
      const left=i>=4?out[dst+i-4]:0
      const up=y>0?out[dst-stride+i]:0
      const upLeft=y>0&&i>=4?out[dst-stride+i-4]:0
      const val=raw[src+i]
      out[dst+i]=(val+(filter===1?left:filter===2?up:filter===3?((left+up)>>1):filter===4?paeth(left,up,upLeft):0))&0xff
    }
  }
  return {width,height,rgba:out}
}

test('manifest defaults toolbar icon to grayscale and ships colored + grayscale PNG sets',()=>{
  const extDir=join(process.cwd(),'extension')
  const manifest=JSON.parse(readFileSync(join(extDir,'manifest.json'),'utf8'))
  expect(manifest.icons).toEqual(ACTIVE_ICONS)
  expect(manifest.action.default_icon).toEqual(INACTIVE_ICONS)

  for(const size of [16,32,48,128] as const){
    const active=decodePngRgba(join(extDir,ACTIVE_ICONS[size]))
    const inactive=decodePngRgba(join(extDir,INACTIVE_ICONS[size]))
    expect([active.width,active.height]).toEqual([size,size])
    expect([inactive.width,inactive.height]).toEqual([size,size])

    let activeColorDiff=0,inactiveMaxDiff=0
    for(let i=0;i<active.rgba.length;i+=4){
      if(active.rgba[i+3]>32){
        activeColorDiff+=Math.abs(active.rgba[i]-active.rgba[i+2])
      }
      if(inactive.rgba[i+3]>0){
        const r=inactive.rgba[i],g=inactive.rgba[i+1],b=inactive.rgba[i+2]
        inactiveMaxDiff=Math.max(inactiveMaxDiff,Math.abs(r-g),Math.abs(g-b),Math.abs(r-b))
      }
    }
    expect(activeColorDiff).toBeGreaterThan(size*size*8)
    expect(inactiveMaxDiff).toBe(0)
  }
})
