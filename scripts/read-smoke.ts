import {openSession,TradeError} from '../src/browser.js'
import {Market} from '../src/market.js'
const session=await openSession()
try{
  let state=await session.auth()
  if(state!=='SIGNED_IN' && process.argv.includes('--login')){
    const deadline=Date.now()+600000
    while(!session.closed()&&Date.now()<deadline&&state!=='SIGNED_IN'){
      await new Promise(resolve=>setTimeout(resolve,1000))
      state=await session.auth()
    }
  }
  if(state!=='SIGNED_IN') throw new TradeError(state)
  const market=new Market(async()=>session)
  const league=(await market.catalog()).leagues[0]
  const result=await market.startSearch({league,filters:{
    lvl:{max:45},price:{max:1,option:'exalted'},category:{option:'armour.helmet'}
  }})
  console.log(league,result.total,result.items.map(({name,base,requirements,price})=>({name,base,requirements,price})))
}finally{await session.close()}
