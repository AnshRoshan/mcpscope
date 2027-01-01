import type {Frame} from './analysis';

export type TrafficTiming = 'all' | 'observed' | 'missing' | 'minimum';
export type TrafficOrder = 'recorded' | 'slowest' | 'fastest';
export type TrafficFacets = {status:string; tool:string; timing:TrafficTiming; minimum:string; order:TrafficOrder};
export const defaultTrafficFacets:TrafficFacets = {status:'',tool:'',timing:'all',minimum:'100',order:'recorded'};

type Row = {data:Pick<Frame,'method'|'toolName'|'status'|'rpcId'|'ordinal'|'durationMs'>};
const maskedName = (name:string) => /\[REDACTED(?: KEY(?: \d+)?)?\]/.test(name);
const toolKey = (name:string) => !name ? 'unnamed' : maskedName(name) ? 'masked' : 'named:'+name;
const measured = (ms:number|null):ms is number => typeof ms==='number' && Number.isFinite(ms) && ms>=0;

export function trafficChoices(rows:readonly Row[]){
  const statuses=new Set<string>(), names=new Map<string,string>();
  for(const {data:f} of rows){
    statuses.add(f.status);
    const key=toolKey(f.toolName);
    names.set(key,key==='unnamed'?'No tool / target':key==='masked'?'Masked name (identity unknown)':f.toolName);
  }
  const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
  return {statuses:[...statuses].sort(compare),tools:[...names].sort((a,b)=>compare(a[0],b[0]))};
}

export function minMillis(text:string):number|null{
  if(!/^\d{1,13}(?:\.\d{1,3})?$/.test(text.trim()))return null;
  const ms=Number(text.trim());
  return ms<=1e12?ms:null;
}

export function trafficView<T extends Row>(rows:readonly T[],query:string,facets:TrafficFacets):T[]{
  const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const minimum=facets.timing==='minimum'?minMillis(facets.minimum):null;
  const result=rows.filter(({data:f})=>{
    if(facets.status && facets.status!==f.status)return false;
    if(facets.tool && facets.tool!==toolKey(f.toolName))return false;
    if(facets.timing==='missing' && measured(f.durationMs))return false;
    if(facets.timing==='observed' && !measured(f.durationMs))return false;
    if(facets.timing==='minimum' && (minimum===null || !measured(f.durationMs) || f.durationMs<minimum))return false;
    const values={method:f.method,tool:f.toolName,status:f.status,id:f.rpcId};
    return words.every(word=>{
      const colon=word.indexOf(':'), key=word.slice(0,colon), needle=word.slice(colon+1);
      if(colon>0 && needle && (key==='method'||key==='tool'||key==='status'||key==='id'))return values[key].toLowerCase().includes(needle);
      return Object.values(values).some(v=>v.toLowerCase().includes(word));
    });
  });
  return result.sort((a,b)=>{
    const x=a.data.durationMs,y=b.data.durationMs;
    if(facets.order!=='recorded'){
      if(measured(x)!==measured(y))return measured(x)?-1:1;
      if(measured(x)&&measured(y)&&x!==y)return facets.order==='slowest'?y-x:x-y;
    }
    return a.data.ordinal-b.data.ordinal;
  });
}

export const trafficFacetCount=(f:TrafficFacets)=>Number(!!f.status)+Number(!!f.tool)+Number(f.timing!=='all')+Number(f.order!=='recorded');
