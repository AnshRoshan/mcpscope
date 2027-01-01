import {parentPort,workerData} from 'node:worker_threads';
import {parseCapture, parseRecordedScope, inspectTools, inspectInputs, inspectResults, createOutputSchemaCompiler, redact} from './src/lib/analysis.ts';
import {scan} from './tools/engine.mjs';
import {projectBaseline} from './tools/artifact.mjs';
import {projectSavedSurface} from './src/lib/saved-surface.ts';
import {summarizeSavedSurfaceComparison} from './src/lib/saved-surface-comparison.ts';
import {normalizeMcporterRecording} from './src/lib/mcporter.ts';
function bound(root){
 const stack=[[root,0]];let count=0;
 while(stack.length){const [x,depth]=stack.pop();if(++count>50000||depth>32)throw Error('Input structure exceeds review limits.');
 if(x&&typeof x==='object'){const values=Object.values(x);if(values.length>2000)throw Error('Input contains too many child fields.');for(const v of values)stack.push([v,depth+1]);}}
}
// Mask the entire name before truncating. Preserve existing expansion of
// short names into full placeholders, while keeping saved-capture labels bounded.
function captureLabel(name,limit,suffix=''){
 const masked=String(redact(name));
 return masked.slice(0,name.length<=limit?160-suffix.length:limit)+suffix;
}
try{
 let result;
 if(workerData.kind==='config'){
  const value=JSON.parse(workerData.body);bound(value);result=scan(value);
 }else if(workerData.kind==='baseline'){
  const value=JSON.parse(workerData.body);bound(value);result=projectBaseline(value);
 }else if(workerData.kind==='saved-surface'){
  // Explicit saved-capture projection only: never parse or replay frames, inspect tools, or trust reported metrics.
  const value=JSON.parse(workerData.body);bound(value);result=projectSavedSurface(value);bound(result);
  if(Buffer.byteLength(JSON.stringify(result),'utf8')>1024*1024)throw Error('Saved surface exceeds review limits.');
 }else if(workerData.kind==='saved-surface-comparison'){
  const {before,after}=workerData;
  if(typeof before!=='string'||typeof after!=='string'||Buffer.byteLength(before)>1024*1024||Buffer.byteLength(after)>1024*1024)throw Error('Saved comparison exceeds review limits.');
  result=summarizeSavedSurfaceComparison(JSON.parse(before),JSON.parse(after));
  bound(result);if(Buffer.byteLength(JSON.stringify(result),'utf8')>16*1024)throw Error('Saved comparison exceeds output limits.');
 }else if(workerData.kind==='capture'){
  const {name,text,format}=JSON.parse(workerData.body);
  if(typeof name!=='string'||!name.trim()||typeof text!=='string')throw Error('A capture name and valid JSON/JSONL are required.');
  if(format!==undefined&&format!=='mcporter')throw Error('Unsupported capture format.');
  if(format==='mcporter'){
   const normalized=normalizeMcporterRecording(text);
   if(!normalized.scopes.length||normalized.scopes.length>10)throw Error('Recording must contain 1 to 10 reviewable scopes.');
   const lifecycleCounts=new Map();for(const item of normalized.lifecycle)lifecycleCounts.set(item.server,(lifecycleCounts.get(item.server)||0)+1);
   let toolCount=0;
   const captures=normalized.scopes.map(scope=>{
    const {schemaEvidence,...capture}=parseRecordedScope(scope);bound(capture);
    toolCount+=capture.tools.length;if(toolCount>1000)throw Error('Capture tool limit exceeded.');
    const compileOutput=createOutputSchemaCompiler();
    const provenance={format:'mcporter',server:scope.server,initiator:scope.initiator,sessionContinuity:normalized.sessionContinuity,lifecycleCount:lifecycleCounts.get(scope.server)||0};
    return {name:captureLabel(name,48,' / '+scope.server+' / '+scope.initiator),...capture,inspection:redact(inspectTools(capture.tools,compileOutput)),resultIssues:redact(inspectResults(capture.frames,capture.tools,schemaEvidence,compileOutput)),inputReviews:inspectInputs(capture.frames,capture.tools,schemaEvidence),provenance};
   });
   result={kind:'mcporter-scopes',captures};
  }else{
  // parseCapture independently enforces the input limits and redacts before retaining.
  const {schemaEvidence,...capture}=parseCapture(text);bound(capture);
  const compileOutput=createOutputSchemaCompiler();
  result={name:captureLabel(name,80),...capture,inspection:redact(inspectTools(capture.tools,compileOutput)),resultIssues:redact(inspectResults(capture.frames,capture.tools,schemaEvidence,compileOutput)),inputReviews:inspectInputs(capture.frames,capture.tools,schemaEvidence)};
  }
  // Inspection and result validation can amplify retained evidence. Apply the same final cap to either capture format before transferring it to the HTTP process.
  bound(result);
  if(Buffer.byteLength(JSON.stringify(result),'utf8')>8*1024*1024)throw Error('Review output exceeds workspace byte limit.');
 }else throw Error('Unknown review type.');
 parentPort.postMessage({ok:true,data:result});
}catch(error){
 // Never echo parser errors that may contain the user's input.
 const message=workerData.kind==='config'?'Configuration could not be reviewed. Check valid JSON, supported object shape, and review limits.':
  workerData.kind==='baseline'?(error?.message==='Incompatible report versions'?'Saved review rules version is incompatible with the current scanner.':'Saved review could not be validated. Check valid JSON, supported artifact structure, and review limits.'):
  workerData.kind==='saved-surface'?'Saved capture surface could not be validated. Check capture-1 format, observed tool catalog, and review limits.':
  workerData.kind==='saved-surface-comparison'?'Saved surfaces could not be compared. Check capture-1 format, observed catalog, and review limits.':
  'Capture could not be reviewed. Check valid JSON or JSONL, supported structure, and review limits.';
 parentPort.postMessage({ok:false,error:message});
}
