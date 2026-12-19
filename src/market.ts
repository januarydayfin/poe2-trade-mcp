import {TradeError,type Session} from './browser.js'
import {getCatalog,type Catalog} from './catalog.js'
import {compile,type SearchInput} from './query.js'
import {search,searchForListing,details,type Listing} from './trade.js'
import {Results} from './results.js'
import {Travel} from './listing.js'
import {confirmLocal,requestTravel} from './confirm.js'

type Cursor=Awaited<ReturnType<typeof search>>&{league:string,pseudos:string[],offset:number}
export class Market{
  private cached?:Catalog
  private results=new Results()
  private cursors=new Map<string,Cursor>()
  private travel=new Travel(
    async item=>{
      const {queryId,pseudos}=this.cursor(item)
      const rows=await details(await this.signedIn(),[item.id],queryId,pseudos)
      return rows.find(row=>row.id===item.id)
    },
    async item=>confirmLocal(await this.session(),item),
    async (item,url,queryId)=>requestTravel(await this.signedIn(),item,url,
      this.cached?.currencies.find(x=>x.id===item.price?.currency)?.text??'',queryId)
  )
  constructor(private session:()=>Promise<Session>){}
  private async signedIn(){
    const s=await this.session()
    const state=await s.auth()
    if(state!=='SIGNED_IN')throw new TradeError(state)
    return s
  }
  async catalog(){
    const session=await this.signedIn()
    return this.cached??=await getCatalog(session)
  }
  private cursor(item:Listing){
    for(const [id,cursor] of this.cursors){
      if(this.results.owns(id,item))return cursor
    }
    throw new TradeError('EXPIRED')
  }
  async startSearch(input:SearchInput){
    const query=compile(input,await this.catalog())
    const result=await search(await this.signedIn(),input.league,query)
    const fields=[...input.preferred??[],...input.required??[]].map(x=>x.id)
    if(input.sort)fields.push(input.sort.field)
    const pseudos=[...new Set(fields.filter(id=>id.startsWith('pseudo.')))]
    const page=this.results.save([],input.sort,input.preferred??[],result.total,result.url)
    this.cursors.set(page.searchId,{...result,league:input.league,pseudos,offset:0})
    if(this.cursors.size>20)this.cursors.delete(this.cursors.keys().next().value!)
    return this.getPage(page.searchId,1)
  }
  async getPage(searchId:string,page:number){
    const c=this.cursors.get(searchId)
    if(!c)throw new TradeError('EXPIRED')
    let loaded=this.results.getPage(searchId,1).loaded
    while(loaded<page*3&&c.offset<c.ids.length){
      const ids=c.ids.slice(c.offset,c.offset+9)
      const rows=await details(await this.signedIn(),ids,c.queryId,c.pseudos)
      const ordered=ids.flatMap(id=>rows.filter(x=>x.id===id))
      this.results.append(searchId,ordered)
      loaded+=ordered.length
      c.offset+=ids.length
    }
    const p=this.results.getPage(searchId,page)
    return {...p,hasNext:p.hasNext||c.offset<c.ids.length,availableIds:c.ids.length,
      ranking:'Trade order; local scores and tie breaks within each batch of up to 9'}
  }
  getItem(ref:string){return this.results.getItem(ref)}
  async checkListing(ref:string){
    const item=this.getItem(ref)
    return {status:await this.travel.checkListing(item),url:this.cursor(item).url}
  }
  async teleport(ref:string){
    const item=this.getItem(ref)
    const cursor=this.cursor(item)
    if(!item.price||!item.travel)return {status:'MANUAL',url:cursor.url}
    const target=await searchForListing(await this.signedIn(),cursor.league,item).catch(()=>undefined)
    const matched=Boolean(target?.ids.includes(item.id))
    const queryId=matched&&target?target.queryId:cursor.queryId
    const url=target&&target.ids.slice(0,10).includes(item.id)?target.url:cursor.url
    return {status:await this.travel.teleport(item,url,queryId),url}
  }
}
