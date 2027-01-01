import {useId,useMemo,useState} from 'react';
import {buildCallEvidence,type CallSchemaEvidence,type EvidenceFrame,type EvidenceLabel,type EvidenceNotice} from '../lib/schema-evidence-view';

type Props={frames:readonly EvidenceFrame[];outputNotices:readonly EvidenceNotice[];reviews?:readonly CallSchemaEvidence[];partial?:boolean};
function EvidenceCell({name,value}:{name:string;value:EvidenceLabel}){
  return <div className="schema-evidence__cell"><dt>{name}</dt><dd><strong data-tone={value.tone}>{value.title}</strong><span>{value.detail}</span></dd></div>;
}

/** Optional review records must come from the trusted local capture projection, never joined by tool name. */
export function SchemaEvidencePanel({frames,outputNotices,reviews,partial=false}:Props){
  const id=useId(),[selected,select]=useState<number|null>(null);
  const rows=useMemo(()=>buildCallEvidence(frames,outputNotices,reviews),[frames,outputNotices,reviews]);
  const activeIndex=Math.max(0,rows.findIndex(r=>r.ordinal===selected));
  const active=rows[activeIndex];
  const reviewed=rows.filter(r=>r.inputReviewRecorded).length;
  const countsId=id+'-counts',pickerId=id+'-picker';
  return <section className="schema-evidence" aria-labelledby={id}>
    <div className="schema-evidence__head">
      <div>
        <h2 id={id}>Recorded call evidence</h2>
        <p>Protocol completion and schema conformance answer different questions.</p>
        {active&&<p id={countsId} className="schema-evidence__counts">Explicit request reviews: {reviewed} / {rows.length} retained call {rows.length===1?'frame':'frames'} (skips included).{partial?' Partial list.':''}</p>}
      </div>
      {active&&<div className="schema-evidence__picker">
        <label htmlFor={pickerId}>Recorded call</label>
        <select id={pickerId} aria-describedby={countsId} value={active.ordinal} onChange={e=>select(Number(e.target.value))}>{rows.map(r=><option key={r.ordinal} value={r.ordinal}>Frame {r.ordinal+1}</option>)}</select>
        <p role="status" aria-atomic="true" className="schema-evidence__position">Call {activeIndex+1} of {rows.length}<span className="schema-evidence__sr-only">. Frame {active.ordinal+1}. Protocol outcome: {active.protocol.title}. Request arguments: {active.input.title}. Result content: {active.output.title}.</span></p>
      </div>}
    </div>
    {active?<dl className="schema-evidence__grid"><EvidenceCell name="Protocol outcome" value={active.protocol}/><EvidenceCell name="Request arguments" value={active.input}/><EvidenceCell name="Result content" value={active.output}/></dl>:<p className="schema-evidence__empty">No retained tool calls to review. A catalog alone describes definitions, not executions.</p>}
    <p className="schema-evidence__foot">{partial?'Partial frame list. Only retained calls are shown. ':''}Missing notes do not establish a match. No request arguments or result values are shown here.</p>
  </section>;
}