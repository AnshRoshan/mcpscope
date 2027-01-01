import {useMemo} from 'react';
import type {Frame} from '../lib/analysis';
import {legacyInitializeVersions,summarizeInitializeEvidence} from '../lib/initialize-evidence';

export function InitializeEvidencePanel({frames,importedCount}:{frames:readonly Frame[];importedCount:number}){
 const evidence=useMemo(()=>summarizeInitializeEvidence(frames),[frames]);
 const labels=[...legacyInitializeVersions,'unrecognized','missing','malformed'] as const;
 return <details className="initialize-evidence">
  <summary>Observed initialize version fields</summary>
  <p>All retained frames in this capture ({frames.length} of {importedCount}), independent of Traffic filters. Only published handshake-era labels are displayed.</p>
  {!evidence?<p>Evidence unavailable; no version inference is made.</p>:<>
   <div className="initialize-evidence__counts">
    <span>Retained initialize requests: <strong>{evidence.retainedRequests}</strong></span>
    <span>Matched result records: <strong>{evidence.matchedResults}</strong></span>
    <span>RPC errors: <strong>{evidence.rpcErrors}</strong></span>
    <span>Pending: <strong>{evidence.pending}</strong></span>
    <span>Ambiguous: <strong>{evidence.ambiguous}</strong></span>
    <span>Other or malformed outcomes: <strong>{evidence.invalidOrOther}</strong></span>
    <span>One-way initialize records (excluded): <strong>{evidence.oneWayRecords}</strong></span>
   </div>
   {evidence.matchedResults===0?<p>No matched initialize result retained; protocol version evidence is unknown.</p>:<>
    {evidence.matchedResults>1&&<p>Multiple matched initialize results retained; do not treat them as one session.</p>}
    <table className="data-table"><caption>Recorded version fields in matched initialize request/result pairs</caption><thead><tr><th scope="col">Version field</th><th scope="col">Offered</th><th scope="col">Returned</th></tr></thead><tbody>{labels.map(label=><tr key={label}><th scope="row">{label}</th><td>{evidence.offered[label]}</td><td>{evidence.returned[label]}</td></tr>)}</tbody></table>
    <p>Pairs with equal recognized labels: {evidence.sameRecognized}; different recognized labels: {evidence.differentRecognized}; indeterminate: {evidence.indeterminate}.</p>
   </>}
  </>}
  <p>These are supplied version fields, not a negotiated version, confirmed client acceptance, compatibility, or session continuity. Unrecognized fields are counted without revealing their values. Modern stateless MCP may not use initialize; absence is not evidence of any protocol version.</p>
 </details>;
}
