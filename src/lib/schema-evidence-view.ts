/** A presentation contract, not a validator or evidence resolver. No raw schema or payload fields are needed. */
export type SchemaCatalog = 'observed' | 'ambiguous' | 'unobserved' | 'unknown';
export type SchemaVerdict = 'valid' | 'invalid' | 'skipped';
export type CallSchemaEvidence = {
  ordinal:number;
  catalog:SchemaCatalog;
  crossedBoundary?:boolean;
  input?:SchemaVerdict;
  inputReason?:'schema-absent'|'schema-invalid'|'masked-evidence'|'evidence-limit'|'arguments-shape';
  output?:SchemaVerdict;
};
export type EvidenceFrame = {ordinal:number; method:string; status:string};
export type EvidenceNotice = {ordinal:number;reason?:string};
export type EvidenceLabel = {title:string; detail:string; tone:'neutral'|'noted'|'warn'|'ok'};
type ReviewState='match'|'mismatch'|'skipped'|'unavailable'|'note'|'not-applicable';
type ReviewLabel=EvidenceLabel&{reviewState:ReviewState};

const label=(title:string,detail:string,tone:EvidenceLabel['tone']='neutral'):EvidenceLabel=>({title,detail,tone});
const ordinalOk=(n:number)=>Number.isInteger(n)&&n>=0&&n<1000;
const protocol=(status:string):EvidenceLabel=>{
  switch(status){
    case 'ok':return label('Result received','The recorded JSON-RPC exchange returned a result.','noted');
    case 'error':return label('RPC error','A JSON-RPC error was recorded.','warn');
    case 'tool error':return label('Tool reported an error','The returned tool result indicated an error.','warn');
    case 'pending':case 'unresolved':return label('No matched response','No response is matched to this request in the recording.');
    case 'ambiguous':return label('Ambiguous correlation','A unique response could not be established.');
    case 'invalid':return label('Invalid exchange','The recorded request or correlation was invalid.','warn');
    case 'notification':return label('Notification','No response is expected for a notification.');
    default:return label('Unavailable','No recognized protocol outcome was provided.');
  }
};

const reviewedLabel=(reviewState:ReviewState,title:string,detail:string,tone:EvidenceLabel['tone']='neutral'):ReviewLabel=>({...label(title,detail,tone),reviewState});
function verdict(stage:'input'|'output',e:CallSchemaEvidence|undefined,conflict:boolean,notes:number,status:string):ReviewLabel {
  // The classification is produced alongside the display label, not inferred from its prose.
  const unavailable=(title:string,detail:string)=>reviewedLabel(e?.[stage]==='skipped'?'skipped':'unavailable',title,detail);
  if(conflict)return reviewedLabel('unavailable','Ambiguous evidence','Multiple review records refer to this frame; no verdict is asserted.');
  if(stage==='output'&&status!=='ok')return reviewedLabel('not-applicable','Not evaluated','No successful tool result is linked to this request.');
  if(e?.crossedBoundary===true&&stage==='output')return reviewedLabel('skipped','Catalog changed','A catalog or transport boundary intervened before the response. No comparison is asserted.');
  if(stage==='output'&&!e?.output){
    return notes?reviewedLabel('note','Review note recorded',notes+' recorded output review '+(notes===1?'note.':'notes.')+' These are not an explicit per-call verdict.','noted'):reviewedLabel('unavailable','Not reported','No explicit result-content verdict is available for this call.');
  }
  if(stage==='input'&&e?.inputReason==='schema-absent')return unavailable('No input schema','No eligible input schema was supplied.');
  if(stage==='input'&&e?.inputReason==='schema-invalid')return unavailable('Schema unavailable','The schema could not be evaluated independently.');
  if(stage==='input'&&e?.inputReason==='masked-evidence')return unavailable('Masked evidence','A redacted value or field prevents a reliable comparison.');
  if(stage==='input'&&e?.inputReason==='evidence-limit')return unavailable('Review limit reached','Retained evidence exceeded the review budget.');
  if(stage==='input'&&e?.input==='invalid'&&e.inputReason==='arguments-shape')return reviewedLabel('mismatch','Invalid argument shape','The supplied arguments were not a JSON object.','warn');
  if(e?.catalog==='ambiguous')return unavailable('Ambiguous definition','A unique schema was not established for this request.');
  if(e?.catalog==='unobserved')return unavailable('No prior definition','No eligible catalog was observed before this request.');
  if(!e||e.catalog!=='observed'){
    return unavailable('Not reported','No explicit '+(stage==='input'?'request-argument':'result-content')+' verdict is available for this call.');
  }
  switch(e[stage]){
    case 'valid':return reviewedLabel('match','Matches observed schema','The reviewer explicitly reported a match for retained '+(stage==='input'?'arguments.':'result content.'),'ok');
    case 'invalid':return reviewedLabel('mismatch','Does not match','The reviewer reported a mismatch against the observed schema.','warn');
    case 'skipped':return reviewedLabel('skipped','Not evaluated','The reviewer skipped this '+(stage==='input'?'input':'output')+' comparison.');
    default:return reviewedLabel('unavailable','Not reported','The reviewer did not provide a '+stage+' verdict.');
  }
}
// Only explicit, versioned reason codes are evidence. Never interpret validator text.
function outputSkip(n:EvidenceNotice){
  switch(n.reason){case 'catalog-changed':case 'catalog-unobserved':case 'catalog-ambiguous':return n.reason;}
}
function skippedOutput(reasons:Set<string>|undefined):ReviewLabel|undefined{
  if(!reasons?.size)return undefined;
  if(reasons.size>1)return reviewedLabel('skipped','Uncertain output evidence','Multiple reasons prevent a reliable result comparison.');
  switch([...reasons][0]){
    case 'catalog-changed':return reviewedLabel('skipped','Catalog changed','A catalog or transport boundary intervened before the response. No comparison is asserted.');
    case 'catalog-unobserved':return reviewedLabel('skipped','No prior definition','No eligible catalog was observed before this request.');
    case 'catalog-ambiguous':return reviewedLabel('skipped','Ambiguous definition','A unique schema was not established for this request.');
  }
}
export function buildCallEvidence(frames:readonly EvidenceFrame[],notices:readonly EvidenceNotice[],reviews:readonly CallSchemaEvidence[]=[]){
  const counts=new Map<number,number>(),records=new Map<number,CallSchemaEvidence>(),duplicates=new Set<number>();
  const skips=new Map<number,Set<string>>();
  for(const n of notices)if(ordinalOk(n.ordinal)){
    counts.set(n.ordinal,(counts.get(n.ordinal)??0)+1);const reason=outputSkip(n);
    if(reason){let set=skips.get(n.ordinal);if(!set)skips.set(n.ordinal,set=new Set());set.add(reason);}
  }
  for(const e of reviews){
    if(!ordinalOk(e.ordinal))continue;
    if(records.has(e.ordinal))duplicates.add(e.ordinal); else records.set(e.ordinal,e);
  }
  return frames.filter(f=>f.method==='tools/call'&&ordinalOk(f.ordinal)).map(f=>{
    const e=records.get(f.ordinal),duplicate=duplicates.has(f.ordinal),notes=counts.get(f.ordinal)??0;
    return {ordinal:f.ordinal,resultReceived:f.status==='ok',outputNoteCount:notes,inputReviewRecorded:!duplicate&&f.status!=='notification'&&(e?.input==='valid'||e?.input==='invalid'||e?.input==='skipped'),protocol:protocol(f.status),input:verdict('input',e,duplicate,notes,f.status),output:(!duplicate&&f.status==='ok'?skippedOutput(skips.get(f.ordinal)):undefined)??verdict('output',e,duplicate,notes,f.status)};
  });
}

export const callEvidenceFilters=[
  {value:'all',label:'All retained calls',description:'All retained call frames are visible.'},
  {value:'input-invalid',label:'Invalid input',description:'Explicit input mismatches only; unavailable or skipped reviews do not imply invalid arguments.'},
  {value:'output-notes',label:'Output review notes',description:'Calls with recorded output notes. A note may be a mismatch or a skipped check.'},
  {value:'output-unverified',label:'Unverified output',description:'Recorded results without an explicit match or mismatch verdict, including notes. No note is not a pass.'},
  {value:'review-skipped',label:'Explicit review skips',description:'Calls with an explicit recorded input or output skip. An absent response or missing review is not itself a skip.'},
] as const;
export type CallEvidenceFilter=typeof callEvidenceFilters[number]['value'];
export type CallEvidenceRow=ReturnType<typeof buildCallEvidence>[number];

function matchesEvidenceFilter(row:CallEvidenceRow,filter:CallEvidenceFilter):boolean{
  switch(filter){
    case 'all':return true;
    case 'input-invalid':return row.inputReviewRecorded&&row.input.reviewState==='mismatch';
    case 'output-notes':return row.outputNoteCount>0;
    case 'output-unverified':return row.resultReceived&&row.output.reviewState!=='match'&&row.output.reviewState!=='mismatch';
    case 'review-skipped':return (row.inputReviewRecorded&&row.input.reviewState==='skipped')||(row.resultReceived&&row.output.reviewState==='skipped');
  }
}
export function filterCallEvidence(rows:readonly CallEvidenceRow[],filter:CallEvidenceFilter):CallEvidenceRow[]{
  return rows.filter(row=>matchesEvidenceFilter(row,filter));
}
export function countCallEvidenceFilters(rows:readonly CallEvidenceRow[]):Record<CallEvidenceFilter,number>{
  const counts:Record<CallEvidenceFilter,number>={all:rows.length,'input-invalid':0,'output-notes':0,'output-unverified':0,'review-skipped':0};
  for(const row of rows)for(const {value} of callEvidenceFilters)if(value!=='all'&&matchesEvidenceFilter(row,value))counts[value]++;
  return counts;
}

/** Project only supported worker states; never retain issues, messages, or payload values.
 * Missing/invalid envelopes yield no trusted verdicts. A future worker may add states. */
export function projectInputEvidence(raw:unknown,frames:readonly EvidenceFrame[]):CallSchemaEvidence[]{
  if(!Array.isArray(raw)||raw.length>1000)return [];
  const calls=new Set(frames.filter(f=>f.method==='tools/call'&&f.status!=='notification'&&ordinalOk(f.ordinal)).map(f=>f.ordinal));
  const rows:CallSchemaEvidence[]=[], seen=new Set<number>();
  for(const value of raw){
    if(!value||typeof value!=='object'||typeof value.ordinal!=='number'||!calls.has(value.ordinal)||seen.has(value.ordinal))return [];
    seen.add(value.ordinal);
    const ordinal=value.ordinal as number;
    if(value.status==='valid'&&value.reason==='conforms')rows.push({ordinal,catalog:'observed',input:'valid'});
    else if(value.status==='invalid'&&(value.reason==='schema-violation'||value.reason==='arguments-shape'))rows.push({ordinal,catalog:'observed',input:'invalid',...(value.reason==='arguments-shape'?{inputReason:'arguments-shape' as const}:{})});
    else if(value.status==='skipped'){
      if(value.reason==='schema-ambiguous')rows.push({ordinal,catalog:'ambiguous',input:'skipped'});
      else if(value.reason==='schema-unobserved')rows.push({ordinal,catalog:'unobserved',input:'skipped'});
      else if(['schema-absent','schema-invalid','masked-evidence','evidence-limit'].includes(value.reason))rows.push({ordinal,catalog:'unknown',input:'skipped',inputReason:value.reason});
    }
  }
  return rows;
}
