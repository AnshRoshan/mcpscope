import type {Frame} from './analysis';
import {explicitOffsetMillis} from './recorded-timestamp';

type TimelineFrame=Pick<Frame,'ordinal'|'status'|'durationMs'|'timestamp'|'response'|'relativeTimingObserved'>;
type Outcome='Result received'|'RPC error'|'Tool reported error'|'Unresolved'|'Ambiguous correlation'|'Invalid exchange'|'Outcome unavailable';
export type RelativeInterval={startMs:number;endMs:number;durationMs:number;overlaps:number};
export type RelativeTimelineRow={ordinal:number;outcome:Outcome;interval:RelativeInterval|null};
export type RelativeTimelineEvidence={requestRows:number;notifications:number;timed:number;unavailable:number;spanMs:number|null;unsafeWindow:boolean;rows:RelativeTimelineRow[]};

function outcome(status:string):Outcome{
 switch(status){
  case 'ok':return 'Result received';
  case 'error':return 'RPC error';
  case 'tool error':return 'Tool reported error';
  case 'pending':return 'Unresolved';
  case 'ambiguous':return 'Ambiguous correlation';
  case 'invalid':return 'Invalid exchange';
  default:return 'Outcome unavailable';
 }
}
function bound(values:readonly number[],n:number,inclusive:boolean){
 let lo=0,hi=values.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(values[mid]<n||(inclusive&&values[mid]===n))lo=mid+1;else hi=mid;}
 return lo;
}
/** The input is ONE active capture's currently visible rows. No matching or
 * cross-capture aggregation occurs here. Absolute instants are transient and
 * must never be returned; intervals use retained millisecond precision only.
 */
export function buildRelativeTimeline(frames:readonly TimelineFrame[]):RelativeTimelineEvidence{
 const rows=frames.filter(f=>f.status!=='notification').map(f=>({ordinal:f.ordinal,outcome:outcome(f.status),interval:null} as RelativeTimelineRow));
 const observed:{row:RelativeTimelineRow;start:number;end:number;duration:number}[]=[];
 let index=0;
 for(const f of frames){
  if(f.status==='notification')continue;
  const row=rows[index++];
  if(f.relativeTimingObserved!==true||!['ok','error','tool error'].includes(f.status)||f.response===null||f.response===undefined||typeof f.durationMs!=='number'||!Number.isSafeInteger(f.durationMs)||f.durationMs<0)continue;
  const start=explicitOffsetMillis(f.timestamp);if(start===null)continue;
  const end=start+f.durationMs;if(!Number.isSafeInteger(end))continue;
  observed.push({row,start,end,duration:f.durationMs});
 }
 observed.sort((a,b)=>a.start-b.start||a.row.ordinal-b.row.ordinal);
 const origin=observed[0]?.start;
 const span=origin===undefined?null:observed.reduce((max,x)=>Math.max(max,x.end-origin),0);
 const unsafeWindow=span!==null&&!Number.isSafeInteger(span);
 if(origin!==undefined&&!unsafeWindow){
  const nonzero=observed.filter(x=>x.duration>0);
  const starts=nonzero.map(x=>x.start).sort((a,b)=>a-b),ends=nonzero.map(x=>x.end).sort((a,b)=>a-b);
  for(const x of observed){
   // Strict positive overlap only. A shared boundary or a zero-length
   // interval is not evidence of overlapping supplied timestamp ranges.
   const overlaps=x.duration===0?0:bound(starts,x.end,false)-bound(ends,x.start,true)-1;
   x.row.interval={startMs:x.start-origin,endMs:x.end-origin,durationMs:x.duration,overlaps};
  }
 }
 const timed=unsafeWindow?0:observed.length;
 const sorted=rows.sort((a,b)=>a.interval&&b.interval?a.interval.startMs-b.interval.startMs||a.ordinal-b.ordinal:a.interval?-1:b.interval?1:a.ordinal-b.ordinal);
 return {requestRows:rows.length,notifications:frames.length-rows.length,timed,unavailable:rows.length-timed,spanMs:unsafeWindow?null:span,unsafeWindow,rows:sorted};
}
