import {z} from 'zod'
import {TradeError,origin,type Session} from './browser.js'

const pairs=z.array(z.object({name:z.string(),values:z.array(z.array(z.unknown()))})).default([])
const mod=z.union([z.string(),z.object({description:z.string(),hash:z.string().optional()})])
const row=z.object({
  id:z.string(),listing:z.object({
    account:z.object({name:z.string(),online:z.unknown().optional()}),price:z.object({amount:z.number(),currency:z.string()}).nullish(),
    fee:z.number().nullish(),hideout_token:z.string().optional()
  }),
  item:z.object({name:z.string(),typeLine:z.string(),baseType:z.string().optional(),id:z.string().optional(),ilvl:z.number().optional(),
    requirements:pairs,properties:pairs,rarity:z.string().optional()
  }).catchall(z.unknown())
})
export function parse<T>(schema:z.ZodType<T>,raw:unknown):T{
  const result=schema.safeParse(raw)
  if(!result.success) throw new TradeError('SCHEMA_CHANGED')
  return result.data
}
export function listing(raw:unknown){
  const {item,listing:l,id}=parse(row,raw)
  const values:Record<string,number>={}
  const mods:string[]=[]
  for(const [key,group] of Object.entries(item)){
    if(!key.endsWith('Mods')||!Array.isArray(group))continue
    for(const entry of parse(z.array(mod),group)){
      const text=typeof entry==='string'?entry:entry.description
      mods.push(text)
      const n=text.match(/[-+]?\d+(?:\.\d+)?/g)
      if(typeof entry!=='string'&&entry.hash&&n?.length===1) values[entry.hash.replace(/^stat\./,'')]=Number(n[0])
    }
  }
  const fields=(rows:typeof item.requirements)=>Object.fromEntries(rows.map(p=>[p.name,p.values.map(v=>String(v[0])).join(' ')]))
  if(l.price) values.price=l.price.amount
  if(item.ilvl!==undefined) values.ilvl=item.ilvl
  if(l.fee!=null) values.fee=l.fee
  for(const p of item.properties){
    const n=parseFloat(String(p.values[0]?.[0]))
    if(Number.isFinite(n)) values[p.name]=n
  }
  return {id,itemId:item.id,name:item.name,base:item.typeLine,baseType:item.baseType,rarity:item.rarity,requirements:fields(item.requirements),
    properties:fields(item.properties),mods,values,seller:l.account.name,online:!!l.account.online,
    price:l.price??null,fee:l.fee??null,travel:!!l.hideout_token}
}
export type Listing=ReturnType<typeof listing>
// Trade drops the original sort when opening a search link. Narrow the result
// before navigation, then require the original listing ID independently.
export function searchForListing(session:Session,league:string,item:Listing){
  if(!item.price||!item.seller)throw new TradeError('MISSING_LISTING_DATA')
  const {amount,currency}=item.price
  const level=item.values.ilvl
  return search(session,league,{
    query:{
      status:{option:'securable'},type:item.baseType||item.base,
      stats:[{type:'and',filters:[]}],
      filters:{
        trade_filters:{filters:{account:{input:item.seller},price:{option:currency,min:amount,max:amount}}},
        ...(level==null?{}:{type_filters:{filters:{ilvl:{min:level,max:level}}}})
      }
    },
    sort:{price:'asc'}
  })
}
export async function search(session:Session,league:string,query:object){
  const path='search/poe2/'+encodeURIComponent(league)
  const data=parse(z.object({id:z.string().regex(/^[\w-]+$/),result:z.array(z.string().regex(/^[a-f0-9]+$/)),total:z.number().optional()}),await session.request(path,query))
  return {queryId:data.id,ids:data.result,total:data.total,url:`${origin}/trade2/${path}/${data.id}`}
}
export async function fetchRows(session:Session,ids:string[],queryId:string,pseudos:string[]){
  const params=new URLSearchParams({query:queryId,realm:'poe2'})
  for(const id of pseudos) params.append('pseudos[]',id)
  const data=await session.request(`fetch/${ids.join(',')}?${params}`)
  return parse(z.object({result:z.array(row.nullable())}),data).result.filter(x=>x!==null)
}
export async function details(session:Session,ids:string[],queryId:string,pseudos:string[]){
  return (await fetchRows(session,ids,queryId,pseudos)).map(listing)
}
