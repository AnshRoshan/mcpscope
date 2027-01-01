import type {Tool} from './analysis';
function record(v:unknown): Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};}
function canonical(v:unknown):string {
  if(v===undefined)return 'undefined';
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(record(v)).sort().map(k=>JSON.stringify(k)+':'+canonical(record(v)[k])).join(',')+'}';
  return JSON.stringify(v);
}
function groups(tools:Tool[]):Map<string,Tool[]> {
  const out=new Map<string,Tool[]>();
  for(const t of tools){const name=typeof t.name==='string'&&t.name.trim()?t.name:'(unnamed tool)';out.set(name,[...(out.get(name)||[]),t]);}
  return out;
}
export type Change={tool:string;kind:string;detail:string;breaking:boolean};
/** Structural review, not a backwards-compatibility proof. Duplicate names cannot be paired. */
export function compareSurfaces(before:Tool[],after:Tool[]):Change[]{
  const a=groups(before),b=groups(after),changes:Change[]=[];
  for(const name of [...new Set([...a.keys(),...b.keys()])].sort()){
    const previous=a.get(name)||[],nextGroup=b.get(name)||[];
    if(previous.length>1||nextGroup.length>1||name==='(unnamed tool)'){
      changes.push({tool:name,kind:'ambiguous',detail:`Cannot reliably pair ${previous.length} before / ${nextGroup.length} after definitions; inspect manually.`,breaking:true});continue;
    }
    if(!nextGroup.length){changes.push({tool:name,kind:'removed',detail:'Tool removed',breaking:true});continue;}
    if(!previous.length){changes.push({tool:name,kind:'added',detail:'Tool added',breaking:false});continue;}
    const old=previous[0],next=nextGroup[0];
    for(const field of ['inputSchema','outputSchema'] as const){
      if(canonical(old[field])===canonical(next[field]))continue;
      if(!old[field]||!next[field]||typeof old[field]!=='object'||typeof next[field]!=='object'||Array.isArray(old[field])||Array.isArray(next[field])){
        changes.push({tool:name,kind:'schema',detail:`${field} added, removed or changed form; inspect constraints.`,breaking:true});continue;
      }
      const left=record(old[field]),right=record(next[field]);const lp=record(left.properties),rp=record(right.properties);
      for(const prop of Object.keys(lp).sort())if(!Object.hasOwn(rp,prop))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} removed`,breaking:true});
      for(const prop of Object.keys(rp).sort()){
        if(!Object.hasOwn(lp,prop))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} added`,breaking:true});
        else if(canonical(lp[prop])!==canonical(rp[prop]))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} changed; inspect constraints.`,breaking:true});
      }
      const lr=Array.isArray(left.required)?left.required:[],rr=Array.isArray(right.required)?right.required:[];
      for(const prop of rr)if(!lr.includes(prop))changes.push({tool:name,kind:'required',detail:`${field}.${String(prop)} became required`,breaking:true});
      for(const prop of lr)if(!rr.includes(prop))changes.push({tool:name,kind:'required',detail:`${field}.${String(prop)} no longer required`,breaking:true});
      // Changes to root constraints (including nested allOf/oneOf/$defs, type, additionalProperties) must not disappear.
      const root=(obj:Record<string,unknown>)=>Object.fromEntries(Object.entries(obj).filter(([k])=>k!=='properties'&&k!=='required'));
      if(canonical(root(left))!==canonical(root(right)))changes.push({tool:name,kind:'schema',detail:`${field} root constraints changed; inspect manually.`,breaking:true});
      if((!Array.isArray(left.required)||!Array.isArray(right.required))&&canonical(left.required)!==canonical(right.required)&&!lr.length&&!rr.length)changes.push({tool:name,kind:'schema',detail:`${field}.required definition changed`,breaking:true});
    }
    if(old.description!==next.description)changes.push({tool:name,kind:'description',detail:'Tool description changed',breaking:false});
    if(canonical(old.annotations)!==canonical(next.annotations))changes.push({tool:name,kind:'annotations',detail:'Annotations changed; review capability assumptions',breaking:true});
  }
  return changes;
}
