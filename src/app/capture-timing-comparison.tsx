import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {summarizeCaptureTiming,type CaptureTimingSummary,type TimingEvidenceFrame} from '../lib/capture-timing-comparison';
import {summarizeDurationDistribution} from '../lib/duration-distribution';
import {DurationDistributionView} from './duration-distribution';
import {renderTimingComparisonHandoff} from '../lib/timing-comparison-handoff';
import {TimingComparisonHandoff} from './timing-comparison-handoff';

type CaptureChoice={id:string;name:string;frameCount:number};
type StoredTiming={captureId:string;data:TimingEvidenceFrame};
type Props={captures:readonly CaptureChoice[];frames:readonly StoredTiming[]};
const count=(n:number)=>String(n);
const time=(n:number|null)=>n===null?'Unavailable':String(n)+' ms';
const retained=(s:CaptureTimingSummary)=>s.importedFrames===null?`${s.retainedFrames} / unknown`:`${s.retainedFrames} / ${s.importedFrames}`;
const coverage=(s:CaptureTimingSummary)=>s.importedFrames===null?'Imported count unavailable':s.retainedFrames===s.importedFrames?'All imported rows retained':'Partial retained rows';
const metrics:[string,(s:CaptureTimingSummary)=>string][]=[
 ['Frame rows: retained / imported',retained],
 ['Retention coverage',coverage],
 ['Recorded tool-call requests',s=>count(s.toolCalls)],
 ['Matched responses',s=>count(s.matched)],
 ['Result received',s=>count(s.resultRows)],
 ['RPC error',s=>count(s.rpcErrors)],
 ['Tool reported error',s=>count(s.toolErrors)],
 ['Unresolved or invalid correlation',s=>count(s.unresolved)],
 ['Matched calls with timing',s=>count(s.timed)],
 ['Matched calls without timing',s=>count(s.missingTiming)],
 ['Observed p50 duration',s=>time(s.p50)],
 ['Observed p95 duration',s=>time(s.p95)],
];

export function CaptureTimingComparison({captures,frames}:Props){
 const id=useId(),[aId,setA]=useState(''),[bId,setB]=useState('');
 const aSelect=useRef<HTMLSelectElement>(null);
 const a=captures.find(c=>c.id===aId),b=captures.find(c=>c.id===bId);
 // Removed selections cannot silently move to a different capture or show stale data.
 useEffect(()=>{if(aId&&!a)setA('');if(bId&&!b)setB('');},[aId,bId,a,b]);
 const compared=useMemo(()=>{
   if(!a||!b||a.id===b.id)return null;
   const aRows=frames.filter(f=>f.captureId===a.id).map(f=>f.data),bRows=frames.filter(f=>f.captureId===b.id).map(f=>f.data);
   return {summaries:[summarizeCaptureTiming(aRows,a.frameCount),summarizeCaptureTiming(bRows,b.frameCount)] as const,
           distributions:[summarizeDurationDistribution(aRows),summarizeDurationDistribution(bRows)] as const,
           handoff:renderTimingComparisonHandoff({frames:aRows,importedFrameCount:a.frameCount},{frames:bRows,importedFrameCount:b.frameCount})};
 },[a,b,frames]);
 const same=!!a&&!!b&&a.id===b.id;
 const options=captures.map((c,index)=>({id:c.id,label:`Capture ${index+1}: ${c.name}`}));
 const labelFor=(key:string)=>options.find(c=>c.id===key)?.label??'';
 return <section className="capture-compare" aria-labelledby={id+'-title'}>
  <header className="capture-compare__head"><div><h2 id={id+'-title'}>Compare recorded tool-call evidence</h2>
   <p>Choose two retained captures. Coverage uses imported frame rows; outcomes and timings use tool-call requests only. No live measurement or shared workload is assumed.</p></div>
   <button className="text-button" type="button" disabled={!aId&&!bId} onClick={()=>{setA('');setB('');aSelect.current?.focus();}}>Reset comparison</button></header>
  <div className="capture-compare__selectors">
   <div><label htmlFor={id+'-a'}>Capture A</label><select ref={aSelect} id={id+'-a'} value={a?.id??''} onChange={e=>setA(e.target.value)} aria-describedby={id+'-status'}><option value="">Choose a capture</option>{options.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>{a&&<p>{labelFor(a.id)}</p>}</div>
   <div><label htmlFor={id+'-b'}>Capture B</label><select id={id+'-b'} value={b?.id??''} onChange={e=>setB(e.target.value)} aria-describedby={id+'-status'}><option value="">Choose a capture</option>{options.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>{b&&<p>{labelFor(b.id)}</p>}</div>
  </div>
  <p id={id+'-status'} role="status" className="capture-compare__status">{compared?'Comparing two independent retained captures.':captures.length<2?'Import at least two captures to compare.':same?'Choose different captures for A and B.':'Choose both captures to see evidence side by side.'}</p>
  {compared&&<>
   <table className="capture-compare__table">
    <caption>Counts and duration samples from retained frames only</caption><thead><tr><th scope="col">Recorded evidence</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
    <tbody>{metrics.map(([name,show])=><tr key={name}><th scope="row">{name}</th><td>{show(compared.summaries[0])}</td><td>{show(compared.summaries[1])}</td></tr>)}</tbody>
   </table>
   <p className="capture-compare__note">Timing samples include matched results and errors with finite observed durations; a measured zero is not missing. Percentiles are nearest-rank on each capture’s timed sample. No rate, traffic mix adjustment, schema or result quality, server identity, cause, or performance improvement is established.</p>
   <DurationDistributionView key={a?.id+'|'+b?.id} left={compared.distributions[0]} right={compared.distributions[1]} coverageA={retained(compared.summaries[0])} coverageB={retained(compared.summaries[1])}/>
   <TimingComparisonHandoff key={JSON.stringify([a?.id,b?.id,compared.handoff])} json={compared.handoff}/>
  </>}
 </section>;
}
