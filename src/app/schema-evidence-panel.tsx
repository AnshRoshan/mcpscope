import {useId,useMemo,useState} from 'react';
import {buildCallEvidence,callEvidenceFilters,countCallEvidenceFilters,filterCallEvidence,type CallEvidenceFilter,type CallSchemaEvidence,type EvidenceFrame,type EvidenceLabel,type EvidenceNotice} from '../lib/schema-evidence-view';

type Props={frames:readonly EvidenceFrame[];outputNotices:readonly EvidenceNotice[];reviews?:readonly CallSchemaEvidence[];partial?:boolean};
function EvidenceCell({name,value}:{name:string;value:EvidenceLabel}){
  return <div className="schema-evidence__cell"><dt>{name}</dt><dd><strong data-tone={value.tone}>{value.title}</strong><span>{value.detail}</span></dd></div>;
}

/** Optional review records must come from the trusted local capture projection, never joined by tool name. */
export function SchemaEvidencePanel({frames,outputNotices,reviews,partial=false}:Props){
  const id=useId(),[selected,select]=useState<number|null>(null),[filter,setFilter]=useState<CallEvidenceFilter>('all');
  const rows=useMemo(()=>buildCallEvidence(frames,outputNotices,reviews),[frames,outputNotices,reviews]);
  const counts=useMemo(()=>countCallEvidenceFilters(rows),[rows]);
  const visible=useMemo(()=>filterCallEvidence(rows,filter),[rows,filter]);
  const activeIndex=Math.max(0,visible.findIndex(r=>r.ordinal===selected)),active=visible[activeIndex];
  const fullPosition=active?rows.findIndex(r=>r.ordinal===active.ordinal)+1:0;
  const reviewed=rows.filter(r=>r.inputReviewRecorded).length;
  const countsId=id+'-counts',pickerId=id+'-picker',filterId=id+'-filter',helpId=id+'-filter-help';
  const changeFilter=(value:string)=>{
    const next=callEvidenceFilters.find(option=>option.value===value)?.value??'all';
    const matching=filterCallEvidence(rows,next);
    select(matching.some(row=>row.ordinal===active?.ordinal)?active.ordinal:matching[0]?.ordinal??null);
    setFilter(next);
  };
  return <section className="schema-evidence" aria-labelledby={id}>
    <div className="schema-evidence__head">
      <div>
        <h2 id={id}>Recorded call evidence</h2>
        <p>Protocol completion and schema conformance answer different questions.</p>
        {rows.length>0&&<p id={countsId} className="schema-evidence__counts">Explicit request reviews: {reviewed} / {rows.length} retained call {rows.length===1?'frame':'frames'} (skips included).{partial?' Partial list.':''}</p>}
      </div>
      {rows.length>0&&<div className="schema-evidence__picker">
        <label htmlFor={filterId}>Evidence filter</label>
        <select id={filterId} aria-describedby={countsId+' '+helpId} value={filter} onChange={e=>changeFilter(e.target.value)}>
          {callEvidenceFilters.map(option=><option key={option.value} value={option.value}>{option.label} ({counts[option.value]})</option>)}
        </select>
        <p id={helpId} className="schema-evidence__filter-help">{callEvidenceFilters.find(option=>option.value===filter)?.description} Filter changes this view only; choose All retained calls to clear.</p>
        <label htmlFor={pickerId}>Recorded call</label>
        <select id={pickerId} aria-describedby={countsId} disabled={!active} value={active?.ordinal??''} onChange={e=>select(Number(e.target.value))}>
          {!active&&<option value="">No matching calls</option>}
          {visible.map(r=><option key={r.ordinal} value={r.ordinal}>Frame {r.ordinal+1}</option>)}
        </select>
        <p role="status" aria-atomic="true" className="schema-evidence__position">{active?(filter==='all'?'Call '+fullPosition+' of '+rows.length:'Match '+(activeIndex+1)+' of '+visible.length+' · Call '+fullPosition+' of '+rows.length):'0 matches / '+rows.length+' retained calls'}{active&&<span className="schema-evidence__sr-only">. Frame {active.ordinal+1}. Protocol outcome: {active.protocol.title}. Request arguments: {active.input.title}. Result content: {active.output.title}.</span>}</p>
      </div>}
    </div>
    {active?<dl className="schema-evidence__grid"><EvidenceCell name="Protocol outcome" value={active.protocol}/><EvidenceCell name="Request arguments" value={active.input}/><EvidenceCell name="Result content" value={active.output}/></dl>:<p className="schema-evidence__empty">{rows.length?'No retained call frames match this evidence filter. Choose All retained calls to see the full list.':'No retained tool calls to review. A catalog alone describes definitions, not executions.'}</p>}
    <p className="schema-evidence__foot">{partial?'Partial frame list. Only retained calls are shown. ':''}Missing notes do not establish a match. No request arguments or result values are shown here.</p>
  </section>;
}