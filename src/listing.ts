import type {Listing} from './trade.js'
import {isDeepStrictEqual} from 'node:util'

export class Travel {
  private busy=false
  constructor(
    private refresh:(offer:Listing)=>Promise<Listing|undefined>,
    private confirm:(offer:Listing)=>Promise<boolean>,
    private send:(offer:Listing,url:string,queryId?:string)=>Promise<'REQUESTED'|'MANUAL'|'UNKNOWN'>
  ){}
  async checkListing(offer:Listing){
    const fresh=await this.refresh(offer)
    if(!fresh)return 'MISSING'
    for(const key of Object.keys(fresh) as (keyof Listing)[]){
      if(key!=='online'&&key!=='travel'&&!isDeepStrictEqual(fresh[key],offer[key]))return 'CHANGED'
    }
    return fresh.travel&&fresh.price?'AVAILABLE':'MANUAL'
  }
  async teleport(offer:Listing,url:string,queryId?:string){
    if(this.busy)return 'BUSY'
    this.busy=true
    try{
      const before=await this.checkListing(offer)
      if(before!=='AVAILABLE')return before
      if(!await this.confirm(offer).catch(()=>false))return 'CANCELLED'
      const after=await this.checkListing(offer)
      if(after!=='AVAILABLE')return after
      return await this.send(offer,url,queryId).catch(()=>'UNKNOWN' as const)
    }finally{this.busy=false}
  }
}
