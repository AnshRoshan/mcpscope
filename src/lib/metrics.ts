import type {Frame} from './analysis';
import {hasMaskedMarker} from './redaction.mjs';
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length;
export function summarizeToolMetrics(frames:Frame[]){
 const groups=new Map<string,Frame[]>();
 // One-way JSON-RPC notifications are captured traffic, not requests awaiting a response.
 // Masked labels also remain in traffic; they cannot establish a per-tool identity.
 for(const f of frames){if(f.method!=='tools/call'||f.status==='notification'||hasMaskedMarker(f.toolName))continue;const key=f.toolName||'(unnamed)';const rows=groups.get(key)||[];rows.push(f);groups.set(key,rows);}
 return [...groups].map(([tool,rows])=>{
  const matched=rows.filter(r=>r.response!==null&&['ok','error','tool error'].includes(r.status));
  const times=matched.flatMap(r=>r.durationMs!==null&&Number.isFinite(r.durationMs)&&r.durationMs>=0?[r.durationMs]:[]).sort((a,b)=>a-b);
  const percentile=(p:number)=>times.length?times[Math.min(times.length-1,Math.ceil(times.length*p)-1)]:null;
  const average=(values:number[])=>values.length?Math.round(values.reduce((sum,n)=>sum+n,0)/values.length):null;
  return {tool,calls:rows.length,matched:matched.length,unresolved:rows.length-matched.length,timed:times.length,p50:percentile(.5),p95:percentile(.95),errors:matched.filter(r=>r.status==='error'||r.status==='tool error').length,meanIn:average(rows.map(r=>bytes(r.request))),meanOut:average(matched.map(r=>bytes(r.response)))};
 }).sort((a,b)=>b.errors-a.errors||(b.p95||0)-(a.p95||0)||a.tool.localeCompare(b.tool));
}
