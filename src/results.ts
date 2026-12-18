import { randomUUID } from 'node:crypto'
import {TradeError} from './browser.js'
import type {Preference,SearchInput} from './query.js'
import type {Listing} from './trade.js'

export type Offer=Listing&{ref:string,matched:string[]}
type Snapshot={items:Offer[],total?:number,url?:string,sort:SearchInput['sort'],preferences:Preference[],batches:number}
export class Results{
  private searches=new Map<string,Snapshot>()
  owns(id:string,item:Listing){return this.searches.get(id)?.items.some(x=>x===item)}
  save(list:Listing[],sort:SearchInput['sort'],preferences:Preference[],total?:number,url?:string){
    const searchId=randomUUID()
    this.searches.set(searchId,{items:[],total,url,sort,preferences,batches:0})
    if(this.searches.size>20)this.searches.delete(this.searches.keys().next().value!)
    this.append(searchId,list)
    return this.getPage(searchId,1)
  }
  append(searchId:string,list:Listing[]){
    const snapshot=this.searches.get(searchId)
    if(!snapshot)throw new TradeError('EXPIRED')
    const {sort,preferences}=snapshot
    if(list.length)snapshot.batches++
    const items=list.map(item=>{
      const matched=preferences.filter(({id,min,max})=>{
        const n=item.values[id]
        return typeof n==='number'&&n>=(min??-Infinity)&&n<=(max??Infinity)
      }).map(x=>x.id)
      return {...item,ref:randomUUID(),matched}
    })
    items.sort((a,b)=>{
      if(sort?.field==='price')return 0
      if(sort){
        const x=a.values[sort.field],y=b.values[sort.field]
        if(x!==y){
          if(x==null)return 1
          if(y==null)return -1
          return sort.direction==='asc'?x-y:y-x
        }
      }
      return b.matched.length-a.matched.length
    })
    snapshot.items.push(...items)
  }
  getPage(searchId:string,page:number){
    const s=this.searches.get(searchId)
    if(!s)throw new TradeError('EXPIRED')
    const start=(page-1)*3
    if(!Number.isSafeInteger(start)||start<0||(page>1&&start>=s.items.length))throw new TradeError('INVALID_PAGE')
    return {searchId,page,items:s.items.slice(start,start+3),hasNext:start+3<s.items.length,
      total:s.total,loaded:s.items.length,sortScope:s.batches>1?'batch':s.total===s.items.length?'all':'loaded',url:s.url,
      hint:s.items.length?undefined:'Relax filters without changing league or budget.'}
  }
  getItem(ref:string){
    for(const s of this.searches.values()){
      const found=s.items.find(item=>item.ref===ref)
      if(found)return found
    }
    throw new TradeError('EXPIRED')
  }
}
