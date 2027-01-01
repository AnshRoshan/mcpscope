import type {Tool} from './analysis';
function record(v:unknown): Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};}
export type Change={tool:string;kind:string;detail:string;breaking:boolean};
export function compareSurfaces(before:Tool[],after:Tool[]):Change[]{
  const a=new Map(before.map(t=>[t.name,t])); const b=new Map(after.map(t=>[t.name,t])); const changes:Change[]=[];
  for(const [name,old] of a){if(!b.has(name)){changes.push({tool:name||'',kind:'removed',detail:'Tool removed',breaking:true});continue;}
    const next=b.get(name)!;
    for(const field of ['inputSchema','outputSchema'] as const){const left=record(old[field]),right=record(next[field]); const lp=record(left.properties),rp=record(right.properties);
      for(const p of Object.keys(lp)) if(!(p in rp)) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} removed`,breaking:true});
      for(const p of Object.keys(rp)) if(!(p in lp)) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} added`,breaking:false});
      for(const p of Object.keys(rp)) if(p in lp && JSON.stringify(lp[p])!==JSON.stringify(rp[p])) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} changed: ${JSON.stringify(lp[p])} → ${JSON.stringify(rp[p])}`,breaking:true});
      const lr=Array.isArray(left.required)?left.required:[],rr=Array.isArray(right.required)?right.required:[];
      for(const p of rr) if(!lr.includes(p)) changes.push({tool:name||'',kind:'required',detail:`${field}.${p} became required`,breaking:true});
      for(const p of lr) if(!rr.includes(p)) changes.push({tool:name||'',kind:'required',detail:`${field}.${p} no longer required`,breaking:false});
    }
    if(old.description!==next.description) changes.push({tool:name||'',kind:'description',detail:`${old.description||'(none)'} → ${next.description||'(none)'}`,breaking:false});
    if(JSON.stringify(old.annotations||{})!==JSON.stringify(next.annotations||{})) changes.push({tool:name||'',kind:'annotations',detail:'Annotations changed',breaking:false});
  }
  for(const [name] of b) if(!a.has(name)) changes.push({tool:name||'',kind:'added',detail:'Tool added',breaking:false});
  return changes;
}
