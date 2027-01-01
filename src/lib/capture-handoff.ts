import type {Frame,SurfaceCoverage} from './analysis';
import type {CallSchemaEvidence} from './schema-evidence-view';

// Structural subset of an already validated, single imported capture. Never pass
// user-selected visible rows: frameCount describes all retained at import.
export type CaptureHandoffSource={
 frameCount:number;surfaceObserved:boolean;surfaceCoverage:SurfaceCoverage;
 tools:readonly unknown[];anomalies:readonly unknown[];
 inspection:{violations:readonly unknown[];findings:readonly unknown[]};
 resultIssues:readonly unknown[];
 // The app has already projected bounded worker inputReviews to this allowlist.
 schemaEvidence?:readonly CallSchemaEvidence[];
};
type HandoffFrame=Pick<Frame,'ordinal'|'method'|'status'|'durationMs'|'response'>;
const fail=()=>{throw Error('Capture evidence is inconsistent or outside supported bounds.');};
const count=(n:unknown,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
const list=(value:unknown,max:number):value is readonly unknown[]=>Array.isArray(value)&&value.length<=max;

// Count only explicit request-time input verdicts attributable to retained calls.
// Omitted/invalid evidence is unavailable, never a fabricated zero/pass/skip.
// A partial retained frame list can legitimately omit reviewed call ordinals.
function retainedInputCounts(evidence:unknown,frameOrdinals:Set<number>,toolOrdinals:Set<number>,frameCount:number){
 if(!Array.isArray(evidence)||evidence.length>1000)return null;
 const seen=new Set<number>(),totals={valid:0,invalid:0,skipped:0};
 for(const row of evidence){
  if(!row||typeof row!=='object'||!count(row.ordinal,frameCount-1)||seen.has(row.ordinal))return null;
  seen.add(row.ordinal);
  if(!frameOrdinals.has(row.ordinal))continue;
  if(!toolOrdinals.has(row.ordinal))return null;
  if(row.input===undefined)continue;
  if(typeof row.input!=='string'||!Object.hasOwn(totals,row.input)||
     (row.input!=='skipped'&&row.catalog!=='observed')||
     !['observed','ambiguous','unobserved','unknown'].includes(row.catalog))return null;
  totals[row.input as keyof typeof totals]++;
 }
 const reported=totals.valid+totals.invalid+totals.skipped;
 return reported?{...totals,reported,unreported:toolOrdinals.size-reported}:null;
}

// Output is constructed from compile-time fixed text, finite integer counts and
// fixed enum branches only. No capture strings, time values, identifiers, names,
// payloads, paths, schema/issue text, hashes, or raw error messages reach HTML.
export const captureHandoffFilename='mcpscope-capture-handoff.html';
export function renderCaptureHandoff(capture:CaptureHandoffSource,frames:readonly HandoffFrame[]):string {
 if(!capture||!count(capture.frameCount,1000)||!list(frames,1000)||frames.length>capture.frameCount||
    typeof capture.surfaceObserved!=='boolean'||!['observed','pagination-observed','unknown'].includes(capture.surfaceCoverage)||
    !list(capture.tools,1000)||!list(capture.anomalies,2000)||
    !capture.inspection||!list(capture.inspection.violations,100000)||!list(capture.inspection.findings,100000)||!list(capture.resultIssues,100000)||
    (capture.surfaceObserved?capture.surfaceCoverage==='unknown':capture.surfaceCoverage==='observed'||capture.tools.length>0))return fail();
 const outcomes={ok:0,error:0,'tool error':0,pending:0,ambiguous:0,invalid:0,notification:0};
 const ordinals=new Set<number>(),toolOrdinals=new Set<number>();let timed=0,toolRequests=0;
 for(const frame of frames){
  if(!frame||!count(frame.ordinal,capture.frameCount-1)||ordinals.has(frame.ordinal)||typeof frame.method!=='string'||typeof frame.status!=='string'||!Object.hasOwn(outcomes,frame.status))return fail();
  ordinals.add(frame.ordinal);
  const status=frame.status as keyof typeof outcomes;
  const matched=status==='ok'||status==='error'||status==='tool error';
  if(matched?frame.response===null||frame.response===undefined:frame.response!==null)return fail();
  if(frame.durationMs!==null&&(!matched||typeof frame.durationMs!=='number'||!Number.isFinite(frame.durationMs)||frame.durationMs<0))return fail();
  outcomes[status]++;
  if(matched&&frame.durationMs!==null)timed++;
  if(status!=='notification'&&frame.method==='tools/call'){toolRequests++;toolOrdinals.add(frame.ordinal);}
 }
 const matches=outcomes.ok+outcomes.error+outcomes['tool error'];
 const unresolved=outcomes.pending+outcomes.ambiguous+outcomes.invalid;
 const requests=matches+unresolved,partial=frames.length!==capture.frameCount;
 const inputReviews=retainedInputCounts(capture.schemaEvidence,ordinals,toolOrdinals,capture.frameCount);
 const surfaceLabel=capture.surfaceCoverage==='pagination-observed'?'Pagination observed; a complete catalog is not established.':capture.surfaceObserved?'A catalog was observed; completeness and current validity were not established.':'No catalog was observed in the capture.';
 const checklist=[
  ...(partial?['Collect or restore omitted frame rows before reading this as a summary of the complete imported scope.']:[]),
  ...(unresolved?['Review unresolved, ambiguous and invalid correlations in the original trusted local workspace.']:[]),
  ...(outcomes.error+outcomes['tool error']?['Review matched error responses with an authorized reviewer; no cause or remediation is established here.']:[]),
  ...(inputReviews&&(inputReviews.invalid||inputReviews.skipped||inputReviews.unreported)?['Review invalid, skipped or unreported request-input evidence privately before drawing schema conclusions.']:[]),
  ...(matches>timed?['Review timing coverage before interpreting performance; no latency measurements are shared here.']:[]),
  ...(!capture.surfaceObserved?['Collect catalog evidence from an authorized source before comparing tool coverage.']:capture.surfaceCoverage==='pagination-observed'?['Review pagination and collect missing catalog pages from an authorized source.']:['Confirm any current tool catalog independently before acting on observed definitions.']),
  ...(capture.anomalies.length+capture.inspection.violations.length+capture.inspection.findings.length+capture.resultIssues.length?['Inspect the original protocol, schema and heuristic notes privately; the counts do not establish severity or unique failing calls.']:[]),
  'Verify actual authorization, runtime behavior, remediation and business impact separately.'
 ];
 return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>MCPscope | Capture review handoff</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}
body{font:15px/1.5 system-ui,sans-serif;color:#15232d;background:#eff4f5;margin:0;overflow-wrap:anywhere}
main{max-width:900px;margin:auto;padding:clamp(16px,4vw,40px)}
h1{font-size:clamp(24px,4vw,34px);margin:0}h2{font-size:19px;margin:0 0 8px}p{margin:8px 0}
.kicker{font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:750;color:#365e67}
section{margin:14px 0;padding:16px;background:#fff;border:1px solid #cbd4d6;border-radius:8px}
.notice{border-left:4px solid #995d09;background:#fff3df;color:#5b380b}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:8px}
dl{margin:0}dl div{border-bottom:1px solid #dce2e3;padding:7px 0;display:flex;align-items:baseline;justify-content:space-between;gap:12px}
dt{font-weight:500}dd{font-weight:700;font-size:1.05em;margin:0;font-variant-numeric:tabular-nums}
.summary div{display:block;border:1px solid #cbd4d6;border-radius:6px;padding:12px}
.summary dd{font-size:1.65em}.muted{color:#3f5764;font-size:.9em}
li{margin:5px 0}ul{padding-left:22px}
footer{font-size:.82em;color:#3f5764;border-top:1px solid #cbd4d6;padding:8px 0}
@media print{@page{margin:13mm}body{background:#fff;font:10pt/1.35 system-ui,sans-serif;color:#121820}main{max-width:none;padding:0}h1{font-size:18pt}h2{font-size:12pt;break-after:avoid}section{margin:5pt 0;padding:7pt;break-inside:avoid;border-radius:0}.notice{background:white;color:#121820}.summary dd{font-size:14pt}.muted,footer{color:#263947}.grid{grid-template-columns:repeat(3,minmax(0,1fr))}li{margin:3px 0}}
</style></head>
<body><main><header><p class="kicker">MCPscope · Count-only handoff · Format 1</p><h1>Capture review brief</h1><p>One imported capture scope. Retained evidence only; no identity, session or live-system claims.</p></header>
<section aria-labelledby="coverage" class="${partial?'notice':''}">
<h2 id="coverage">Coverage first</h2>
<p><strong>${partial?'Partial retained rows':'All imported frame rows retained'}</strong> — ${frames.length} of ${capture.frameCount}. This is not coverage of the full session, server, or production traffic.</p>
<p>${surfaceLabel}</p>
<dl class="grid summary"><div><dt>Request rows</dt><dd>${requests}</dd></div><div><dt>Matched request rows</dt><dd>${matches}</dd></div><div><dt>Timed matched rows</dt><dd>${timed}</dd></div></dl>
<p class="muted">Denominators differ. Notifications are excluded from requests and timing. No duration values or statistical estimates are exported.</p></section>
<section aria-labelledby="outcome"><h2 id="outcome">Request and notification outcomes</h2>
<dl><div><dt>Matched protocol success</dt><dd>${outcomes.ok}</dd></div><div><dt>Matched RPC error</dt><dd>${outcomes.error}</dd></div><div><dt>Matched tool error</dt><dd>${outcomes['tool error']}</dd></div><div><dt>Pending / without a matched response</dt><dd>${outcomes.pending}</dd></div><div><dt>Ambiguous correlation</dt><dd>${outcomes.ambiguous}</dd></div><div><dt>Invalid request ID</dt><dd>${outcomes.invalid}</dd></div><div><dt>Notification rows (not requests)</dt><dd>${outcomes.notification}</dd></div><div><dt>Tool-call request rows (subset)</dt><dd>${toolRequests}</dd></div></dl>
<p class="muted">Protocol success is not evidence of valid output, safe execution or permission. Unmatched rows are not counted as confirmed errors.</p></section>
<section aria-labelledby="input-review"><h2 id="input-review">Recorded request-input review</h2>
${inputReviews?`<p><strong>Explicit request-input reviews: ${inputReviews.reported} of ${toolRequests} retained tool-call request rows.</strong></p><dl><div><dt>Valid input verdicts</dt><dd>${inputReviews.valid}</dd></div><div><dt>Invalid input verdicts</dt><dd>${inputReviews.invalid}</dd></div><div><dt>Skipped input reviews</dt><dd>${inputReviews.skipped}</dd></div><div><dt>Retained calls without a reported verdict</dt><dd>${inputReviews.unreported}</dd></div></dl>`:`<p><strong>Request-input verdicts not reported.</strong> ${toolRequests?'No explicit verdicts were attributable to these retained tool-call request rows.':'No retained tool-call request rows to summarize.'}</p>`}
<p class="muted">Only actual request-time input verdicts from retained call rows are counted. Skipped or unreported inputs do not establish a match or violation. A valid input verdict pertains to the retained argument evidence and eligible schema, not protocol success, valid output, safe execution or permissions.</p></section>
<section aria-labelledby="observations"><h2 id="observations">Imported inspection and catalog notes</h2>
<dl><div><dt>Observed definition entries (not unique tools)</dt><dd>${capture.tools.length}</dd></div><div><dt>Protocol anomaly notes</dt><dd>${capture.anomalies.length}</dd></div><div><dt>Definition inspection violations</dt><dd>${capture.inspection.violations.length}</dd></div><div><dt>Heuristic capability findings</dt><dd>${capture.inspection.findings.length}</dd></div><div><dt>Output review notes (may include skips)</dt><dd>${capture.resultIssues.length}</dd></div></dl>
<p class="muted">These counts come from the imported scope, not the visible or retained subset; multiple notes can refer to a single definition or call. Absence of a note does not establish safety or schema conformance.</p></section>
<section aria-labelledby="next"><h2 id="next">Suggested review order</h2><ul>${checklist.map(item=>`<li>${item}</li>`).join('')}</ul></section>
<footer>No capture names, server/tool identities, timestamps, durations, messages, arguments, payloads, paths, digests, or raw note text are included. Even aggregate operational counts may be confidential; inspect this brief and share only with intended recipients. This is a local passive review of supplied evidence, not authentication or safety certification.</footer></main></body></html>`;
}
