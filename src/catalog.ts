import { z } from 'zod'
import type { Session } from './browser.js'
import { parse } from './trade.js'

const option=z.object({id:z.union([z.string(),z.number()]).nullable(),text:z.string()})
const field=z.object({
  id:z.string(),text:z.string().optional(),minMax:z.unknown().optional(),
  option:z.object({options:z.array(option)}).optional(),input:z.unknown().optional()
})
const groups=z.array(z.object({id:z.string(),filters:z.array(field)}))
const stats=z.array(z.object({entries:z.array(field)}))
const leagues=z.array(z.object({realm:z.string(),id:z.string()}))

export function catalog(l:unknown,f:unknown,s:unknown){
  const filters=parse(groups,f).flatMap(g=>g.filters.map(x=>({...x,group:g.id})))
  return {leagues:parse(leagues,l).filter(x=>x.realm==='poe2').map(x=>x.id),
    filters,stats:parse(stats,s).flatMap(x=>x.entries),
    currencies:filters.find(x=>x.id==='price')?.option?.options.filter(x=>x.id!=null)??[]}
}
export type Catalog=ReturnType<typeof catalog>
export async function getCatalog(session:Session){
  const read=async (name:string)=>parse(z.object({result:z.array(z.unknown())}),await session.request(`data/${name}`)).result
  return catalog(await read('leagues'),await read('filters'),await read('stats'))
}
