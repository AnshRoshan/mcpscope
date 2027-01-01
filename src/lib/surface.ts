import type {Tool} from './analysis';
function record(v:unknown): Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};}
/** Missing keywords are empty constraints; explicitly malformed values are not. */
function propertyMap(v:unknown):Record<string,unknown>|null {
  if(v===undefined)return {};
  return v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
}
function requiredNames(v:unknown):string[]|null {
  if(v===undefined)return [];
  if(!Array.isArray(v)||!v.every(x=>typeof x==='string')||new Set(v).size!==v.length)return null;
  return v;
}
function canonical(v:unknown):string {
  if(v===undefined)return 'undefined';
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(record(v)).sort().map(k=>JSON.stringify(k)+':'+canonical(record(v)[k])).join(',')+'}';
  return JSON.stringify(v);
}
// Masking can collapse two distinct source keys or values. Even literal
// placeholder strings are indistinguishable from automatically masked data.
function containsMaskedEvidence(value:unknown):boolean {
  const marker=/\[REDACTED(?: KEY(?: [0-9]+)?)?\]/;
  const stack:unknown[]=[value];
  while(stack.length){
    const next=stack.pop();
    if(typeof next==='string'&&marker.test(next))return true;
    if(next&&typeof next==='object')for(const [key,child] of Object.entries(next)){
      if(marker.test(key))return true;
      stack.push(child);
    }
  }
  return false;
}
function groups(tools:Tool[]):Map<string,Tool[]> {
  const out=new Map<string,Tool[]>();
  for(const t of tools){const name=typeof t.name==='string'&&t.name.trim()?t.name:'(unnamed tool)';out.set(name,[...(out.get(name)||[]),t]);}
  return out;
}
export type Change={tool:string;kind:string;detail:string;breaking:boolean};
/** Structural review, not a backwards-compatibility proof. Duplicate names cannot be paired. */
export function compareSurfaces(before:Tool[],after:Tool[]):Change[]{
  // A masked name (including a literal placeholder) cannot establish identity
  // across observations. Count such definitions without attributing drift.
  const masked=(tool:Tool)=>typeof tool.name==='string'&&containsMaskedEvidence(tool.name);
  const maskedBefore=before.filter(masked).length,maskedAfter=after.filter(masked).length;
  const a=groups(before.filter(t=>!masked(t))),b=groups(after.filter(t=>!masked(t))),changes:Change[]=[];
  if(maskedBefore||maskedAfter)changes.push({tool:'[REDACTED]',kind:'ambiguous',detail:`Masked tool identities not compared: ${maskedBefore} before / ${maskedAfter} after definitions; changes indeterminate, inspect manually.`,breaking:false});
  for(const name of [...new Set([...a.keys(),...b.keys()])].sort()){
    const previous=a.get(name)||[],nextGroup=b.get(name)||[];
    if(previous.length>1||nextGroup.length>1||name==='(unnamed tool)'){
      changes.push({tool:name,kind:'ambiguous',detail:`Cannot reliably pair ${previous.length} before / ${nextGroup.length} after definitions; inspect manually.`,breaking:true});continue;
    }
    if(!nextGroup.length){changes.push({tool:name,kind:'removed',detail:'Tool removed',breaking:true});continue;}
    if(!previous.length){changes.push({tool:name,kind:'added',detail:'Tool added',breaking:false});continue;}
    const old=previous[0],next=nextGroup[0];
    const maskedField=(field:'inputSchema'|'outputSchema'|'description'|'annotations')=>{
      if(!containsMaskedEvidence(old[field])&&!containsMaskedEvidence(next[field]))return false;
      changes.push({tool:name,kind:'ambiguous',detail:`${field} contains masked keys or values; changes indeterminate, inspect manually.`,breaking:false});return true;
    };
    for(const field of ['inputSchema','outputSchema'] as const){
      if(maskedField(field))continue;
      if(canonical(old[field])===canonical(next[field]))continue;
      if(!old[field]||!next[field]||typeof old[field]!=='object'||typeof next[field]!=='object'||Array.isArray(old[field])||Array.isArray(next[field])){
        changes.push({tool:name,kind:'schema',detail:`${field} added, removed or changed form; inspect constraints.`,breaking:true});continue;
      }
      const left=record(old[field]),right=record(next[field]);
      const lp=propertyMap(left.properties),rp=propertyMap(right.properties);
      if(lp===null||rp===null){
        if(canonical(left.properties)!==canonical(right.properties))changes.push({tool:name,kind:'schema',detail:`${field}.properties changed with a malformed container; inspect manually.`,breaking:true});
      }else{
        for(const prop of Object.keys(lp).sort())if(!Object.hasOwn(rp,prop))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} removed`,breaking:true});
        for(const prop of Object.keys(rp).sort()){
          if(!Object.hasOwn(lp,prop))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} added`,breaking:true});
          else if(canonical(lp[prop])!==canonical(rp[prop]))changes.push({tool:name,kind:'schema',detail:`${field}.${prop} changed; inspect constraints.`,breaking:true});
        }
      }
      const lr=requiredNames(left.required),rr=requiredNames(right.required);
      if(lr===null||rr===null){
        if(canonical(left.required)!==canonical(right.required))changes.push({tool:name,kind:'schema',detail:`${field}.required changed with a malformed definition; inspect manually.`,breaking:true});
      }else{
        for(const prop of rr)if(!lr.includes(prop))changes.push({tool:name,kind:'required',detail:`${field}.${prop} became required`,breaking:true});
        for(const prop of lr)if(!rr.includes(prop))changes.push({tool:name,kind:'required',detail:`${field}.${prop} no longer required`,breaking:true});
      }
      // Changes to root constraints (including nested allOf/oneOf/$defs, type, additionalProperties) must not disappear.
      const root=(obj:Record<string,unknown>)=>Object.fromEntries(Object.entries(obj).filter(([k])=>k!=='properties'&&k!=='required'));
      if(canonical(root(left))!==canonical(root(right)))changes.push({tool:name,kind:'schema',detail:`${field} root constraints changed; inspect manually.`,breaking:true});
    }
    if(!maskedField('description')&&old.description!==next.description)changes.push({tool:name,kind:'description',detail:'Tool description changed',breaking:false});
    if(!maskedField('annotations')&&canonical(old.annotations)!==canonical(next.annotations))changes.push({tool:name,kind:'annotations',detail:'Annotations changed; review capability assumptions',breaking:true});
  }
  return changes;
}
