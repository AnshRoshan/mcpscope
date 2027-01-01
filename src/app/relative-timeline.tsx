import {useEffect,useId,useMemo,useState} from 'react';
import type {Frame} from '../lib/analysis';
import {buildRelativeTimeline,type RelativeInterval} from '../lib/relative-timeline';

type VisibleFrame={id:string;data:Frame};
type Props={rows:readonly VisibleFrame[];retainedCount:number;importedCount:number;onInspect:(id:string)=>void};
const pageSize=12;
const ms=(n:number)=>n.toLocaleString('en-US')+' ms';

function IntervalBar({interval,span}:{interval:RelativeInterval;span:number}){
 const start=span?interval.startMs/span*1000:0,end=span?interval.endMs/span*1000:0;
 return <svg className="relative-timeline__bar" viewBox="0 0 1000 16" preserveAspectRatio="none" aria-hidden="true" focusable="false">
  <rect className="relative-timeline__rail" x={0} y={5} width={1000} height={6} rx={2}/>
  {interval.durationMs===0?<line className="relative-timeline__point" x1={start} x2={start} y1={2} y2={14} vectorEffect="non-scaling-stroke"/>:<rect className="relative-timeline__interval" x={start} y={3} width={end-start} height={10} rx={2}/>}
 </svg>;
}

export function RelativeTimeline({rows,retainedCount,importedCount,onInspect}:Props){
 const id=useId(),[page,setPage]=useState(0);
 const evidence=useMemo(()=>buildRelativeTimeline(rows.map(r=>r.data)),[rows]);
 const ids=useMemo(()=>new Map(rows.map(r=>[r.data.ordinal,r.id])),[rows]);
 useEffect(()=>setPage(0),[rows]);
 const pages=Math.max(1,Math.ceil(evidence.rows.length/pageSize)),current=Math.min(page,pages-1),shown=evidence.rows.slice(current*pageSize,(current+1)*pageSize);
 return <details className="relative-timeline">
  <summary>Observed relative timing (visible requests)</summary>
  <p className="relative-timeline__explain">Illustrates supplied timestamp intervals for correlated requests in this one capture, at retained millisecond precision. Origin is the earliest eligible start among currently visible rows; it is not a session start.</p>
  <p className="relative-timeline__coverage" role="status" aria-atomic="true">Visible frames: {rows.length} / {retainedCount} retained ({retainedCount} / {importedCount} imported). Eligible request intervals: {evidence.timed} / {evidence.requestRows} visible requests; {evidence.unavailable} unavailable, {evidence.notifications} notifications excluded.</p>
  {evidence.unsafeWindow?<p>Supplied timestamps exceed a safe common relative time range. No relative intervals or overlap counts are asserted.</p>:evidence.spanMs===null?<p>No eligible relative timing evidence for the visible requests. Both matched endpoints must use valid explicit time offsets.</p>:<p className="relative-timeline__axis">Common relative axis: 0 to {ms(evidence.spanMs)}. Bars represent supplied intervals; a point marks measured zero duration. Exact text values below are authoritative.</p>}
  {shown.length>0&&<>
   <div className="relative-timeline__pager"><button type="button" className="button" aria-label="Previous timing page" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button>
    <span role="status" aria-atomic="true">Requests {current*pageSize+1}–{current*pageSize+shown.length} of {evidence.rows.length}</span>
    <button type="button" className="button" aria-label="Next timing page" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div>
   <ol className="relative-timeline__rows" aria-label="Relative request timing">
    {shown.map(row=><li key={row.ordinal} className="relative-timeline__row">
      <div className="relative-timeline__rowhead"><button className="text-button" type="button" onClick={()=>{const key=ids.get(row.ordinal);if(key)onInspect(key);}}>Inspect frame {String(row.ordinal+1).padStart(3,'0')}</button><span>{row.outcome}</span></div>
      {row.interval?<><IntervalBar interval={row.interval} span={evidence.spanMs??0}/><dl className="relative-timeline__facts"><div><dt>Relative start</dt><dd>{ms(row.interval.startMs)}</dd></div><div><dt>Relative end</dt><dd>{ms(row.interval.endMs)}</dd></div><div><dt>Observed duration</dt><dd>{ms(row.interval.durationMs)}</dd></div><div><dt>Other overlapping intervals</dt><dd>{row.interval.overlaps}</dd></div></dl></>:<p className="relative-timeline__unavailable">Timing unavailable; no interval or overlap count asserted.</p>}
    </li>)}
   </ol>
  </>}
  <p className="relative-timeline__note" id={id+'-note'}>Overlap means a positive intersection of two eligible supplied timestamp ranges among all visible requests, including other pages. Shared boundaries and zero-length intervals do not overlap. Filters can hide intervals and change the relative origin. No true simultaneous execution, shared session continuity, time-window rate, server identity, performance improvement or cause is established.</p>
 </details>;
}
