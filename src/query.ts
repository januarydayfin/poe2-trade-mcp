import {z} from 'zod'
import {TradeError} from './browser.js'
import type { Catalog } from './catalog.js'

const range=z.strictObject({min:z.number().optional(),max:z.number().optional(),option:z.union([z.string(),z.number()]).optional()})
const stat=range.extend({id:z.string().min(1)})
export const searchSchema=z.strictObject({
  league:z.string(),name:z.string().max(150).optional(),type:z.string().max(150).optional(),
  filters:z.record(z.string(),range).optional(),
  required:z.array(stat).max(50).optional(),preferred:z.array(stat).max(30).optional(),
  sort:z.strictObject({field:z.string(),direction:z.enum(['asc','desc'])}).optional()
})
export type SearchInput=z.infer<typeof searchSchema>
export type Preference=z.infer<typeof stat>
type Range=z.infer<typeof range>
function validate(value:Range,field?:Catalog['stats'][number]){
  if(!field) throw new TradeError('UNKNOWN_FILTER')
  const {min,max,option}=value
  if(min!=null&&max!=null&&min>max) throw new TradeError('INVALID_RANGE')
  if(option!=null&&!field.input&&!field.option?.options.some(x=>x.id===option)) throw new TradeError('INVALID_OPTION')
}
export function compile(input:SearchInput,c:Catalog){
  if(!c.leagues.includes(input.league)) throw new TradeError('UNKNOWN_LEAGUE')
  const filters:Record<string,{filters:Record<string,Range|{input:string}>}>={}
  const category=String(input.filters?.category?.option??'').split('.')[0]
  let status='any'
  for(const [key,value] of Object.entries(input.filters??{})){
    const field=c.filters.find(x=>x.id===key)
    if(!field)throw new TradeError('UNKNOWN_FILTER')
    validate(value,field)
    if(!field.minMax&&(value.min!=null||value.max!=null)) throw new TradeError('INVALID_RANGE')
    if(!Object.keys(value).length)throw new TradeError('INVALID_RANGE')
    if(category&&((key.startsWith('map_')&&category!=='map')||(key.startsWith('gem_')&&category!=='gem')))
      throw new TradeError('INCOMPATIBLE')
    if(key==='status'){status=String(value.option);continue}
    const group=filters[field.group]??={filters:{}}
    group.filters[key]=field.input?{input:String(value.option)}:value
  }
  for(const value of [...input.required??[],...input.preferred??[]]){
    validate(value,c.stats.find(x=>x.id===value.id))
  }
  const required=(input.required??[]).map(({id,...value})=>({id,value}))
  const sort=input.sort
  if(sort&&!['price','ilvl','fee'].includes(sort.field)&&!c.stats.some(x=>x.id===sort.field)&&
    !c.filters.some(f=>f.group==='equipment_filters'&&f.text===sort.field))throw new TradeError('UNKNOWN_SORT')
  const serverSort=sort&&(sort.field==='price'||c.stats.some(x=>x.id===sort.field))
    ?{[sort.field==='price'?'price':'stat.'+sort.field]:sort.direction}:{price:'asc'}
  return {query:{status:{option:status},name:input.name,type:input.type,filters,stats:[{type:'and',filters:required}]},sort:serverSort}
}
