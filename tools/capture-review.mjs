#!/usr/bin/env node
// Passive summary of a caller-selected recording. No server, network client, replay or config discovery.
import {constants,existsSync,openSync,fstatSync,readSync,closeSync,lstatSync,writeFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';

const help = `Offline capture review · Node.js 24+
  node tools/capture-review.mjs <local-input-file|-> [--format generic|mcporter] [--summary-version 1|2] [--out <new-summary.json>]
  node tools/capture-review.mjs --help

generic (default): sanitized MCP JSON or JSONL. mcporter: explicit MCPorter NDJSON; no format autodetection.
Default summary 1 is unchanged. Explicit --summary-version 2 adds per-scope request-input review counts.
Reads one regular UTF-8 file or explicit standard input (-), up to 1 MiB.
Standard input must be non-interactive and reach EOF within 5 seconds. A separate bounded local worker reviews the complete input; starts no server.
Writes one count-only JSON summary to stdout or, with --out, to a new file in an existing directory.
No call arguments, names, raw server identifiers, schemas or detailed findings are exported.
Exit 0 means a review was produced, not that a system was audited or safe. Errors exit 1.
Source checkout: build first with bun run build:standalone. The portable folder needs only Node.
`;
const codes={
  USAGE:'Invalid arguments. Use --help for usage.',
  INPUT:'Could not read the selected local regular UTF-8 file within the 1 MiB limit.',
  STDIN:'Could not read complete non-interactive UTF-8 standard input within 1 MiB and 5 seconds.',
  WORKER:'Bundled review worker unavailable. Extract the complete package or build the source checkout.',
  REVIEW:'Recording could not be reviewed. Check the selected format, structure and review limits.',
  OUTPUT:'Could not create a new output file. Use a fresh filename in an existing local directory.',
  INCOMPLETE:'Writing the newly created output file failed. It may be incomplete; inspect it before retrying.',
};
class CliError extends Error{constructor(code){super(codes[code]);this.code=code}}
const fail=code=>{throw new CliError(code)};
const maxBytes=1024*1024;
function local(path){
  // UNC shares/device namespaces and URLs are not accepted. A local path on a mounted
  // or mapped network drive cannot in general be distinguished; choose local storage.
  return typeof path==='string'&&path.length>0&&!path.startsWith('-')&&!/^(?:[\\/]{2}|[A-Za-z][A-Za-z\d+.-]*:\/\/)/.test(path);
}
function parse(args){
  if((args[0]!=='-'&&!local(args[0]))||args.length%2!==1)fail('USAGE');
  const options={format:'generic',summaryVersion:1,out:null},seen=new Set();
  for(let i=1;i<args.length;i+=2){
    const key=args[i],v=args[i+1];
    if(seen.has(key))fail('USAGE');seen.add(key);
    if(key==='--format'&&['generic','mcporter'].includes(v))options.format=v;
    else if(key==='--summary-version'&&['1','2'].includes(v))options.summaryVersion=Number(v);
    else if(key==='--out'&&local(v))options.out=v;
    else fail('USAGE');
  }
  return {input:args[0],...options};
}
function readInput(path){
  let fd;
  try{
    if(!lstatSync(path).isFile())fail('INPUT');
    fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0));
    const opened=fstatSync(fd);if(!opened.isFile()||opened.size>maxBytes)fail('INPUT');
    const bytes=Buffer.alloc(maxBytes+1);let n=0;
    while(n<bytes.length){const k=readSync(fd,bytes,n,bytes.length-n,null);if(!k)break;n+=k;}
    if(!n||n>maxBytes)fail('INPUT');
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n));
  }catch{fail('INPUT')}finally{if(fd!==undefined)closeSync(fd)}
}
// Literal '-' alone opts into the caller's stdin. Do not inspect any other
// file, await interactive input, or treat a partial stream as a recording.
// Bound allocation before reading; keep the same byte cap and strict decoder
// as file input. The total 5s EOF deadline is independent of the worker's.
async function readStdin(){
  let input;
  try{input=process.stdin;}catch{fail('STDIN')}
  if(input.isTTY)fail('STDIN');
  const bytes=Buffer.alloc(maxBytes),deadline=performance.now()+5000;
  return new Promise((resolve,reject)=>{
    let n=0,settled=false;
    const invalid=()=>new CliError('STDIN');
    const finish=error=>{
      if(settled)return;
      settled=true;clearTimeout(timer);input.pause();
      if(error){input.destroy();reject(error);return}
      try{
        if(!n||performance.now()>=deadline)throw invalid();
        resolve(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n)));
      }catch{reject(invalid())}
    };
    const timer=setTimeout(()=>finish(invalid()),5000);
    // Keep the error handler active through destroy, so pipe read/close
    // diagnostics cannot become uncaught errors or echo supplied data.
    input.on('error',()=>finish(invalid()));
    input.once('close',()=>finish(invalid()));
    input.once('end',()=>finish());
    input.on('data',chunk=>{
      if(settled)return;
      if(!Buffer.isBuffer(chunk)||n+chunk.length>maxBytes||performance.now()>=deadline){finish(invalid());return}
      chunk.copy(bytes,n);n+=chunk.length;
    });
  });
}
async function review(text,format){
  const inSource=existsSync(new URL('../package.json',import.meta.url));
  const url=new URL(inSource?'../dist/review-worker.mjs':'../review-worker.mjs',import.meta.url);
  if(!existsSync(url))fail('WORKER');
  const body=JSON.stringify({name:'Offline capture',text,...(format==='mcporter'?{format}:{})});
  // Same bounded JSON wrapper as the HTTP capture admission path.
  if(Buffer.byteLength(body)>2*maxBytes)fail('REVIEW');
  const worker=new Worker(url,{workerData:{kind:'capture',body},env:{},execArgv:[],stdout:true,stderr:true,
    resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32,stackSizeMb:4}});
  // Diagnostics from third-party schema validators can contain supplied strings.
  // Never forward them into the machine-readable output or failure records.
  worker.stdout.resume();worker.stderr.resume();
  let timer;
  try{return await new Promise((resolve,reject)=>{
    const refused=()=>reject(new CliError('REVIEW'));
    timer=setTimeout(refused,5000);
    worker.once('message',m=>m?.ok===true?resolve(m.data):refused());
    worker.once('error',refused);worker.once('exit',refused);
  })}finally{clearTimeout(timer);await worker.terminate()}
}
// Count only attributable request-time evidence. The worker reports an optional
// bounded list keyed by the request's ordinal, local to this one capture scope.
// Recognized status/reason pairs mirror the browser input-evidence projection;
// never infer a verdict from protocol status, validator text or absence of notes.
function inputReviewCounts(cap){
  const requests=cap.frames.filter(f=>f.method==='tools/call'&&f.status!=='notification');
  const retainedToolCallRequests=requests.length;
  const unavailable=()=>({coverage:retainedToolCallRequests?'not-reported':'no-retained-tool-calls',
    retainedToolCallRequests,reported:0,valid:null,invalid:null,skipped:null,unreported:retainedToolCallRequests});
  if(!retainedToolCallRequests||!Array.isArray(cap.inputReviews)||cap.inputReviews.length>1000)return unavailable();
  const ordinals=new Set(requests.map(f=>f.ordinal));
  // Reject ambiguous or out-of-bounds attribution. A structurally invalid list
  // invalidates the scope's review counts, not its independent protocol evidence.
  const frameOrdinals=new Set(cap.frames.map(f=>f.ordinal));
  if(frameOrdinals.size!==cap.frames.length||[...frameOrdinals].some(n=>!Number.isInteger(n)||n<0||n>=1000))return unavailable();
  const totals={valid:0,invalid:0,skipped:0},seen=new Set();
  for(const r of cap.inputReviews){
    if(!r||typeof r!=='object'||!ordinals.has(r.ordinal)||seen.has(r.ordinal))return unavailable();
    seen.add(r.ordinal);
    if(r.status==='valid'&&r.reason==='conforms')totals.valid++;
    else if(r.status==='invalid'&&['schema-violation','arguments-shape'].includes(r.reason))totals.invalid++;
    else if(r.status==='skipped'&&['schema-ambiguous','schema-unobserved','schema-absent','schema-invalid','masked-evidence','evidence-limit'].includes(r.reason))totals.skipped++;
    // Unknown future status/reason pairs provide no recognized verdict here.
  }
  const reported=totals.valid+totals.invalid+totals.skipped;
  if(!reported)return unavailable();
  const unreported=retainedToolCallRequests-reported;
  return {coverage:unreported?'partially-reported':'all-retained-requests-reported',retainedToolCallRequests,reported,...totals,unreported};
}
function scope(cap,index,format,summaryVersion){
  const statuses={ok:0,error:0,toolError:0,pending:0,notification:0,ambiguous:0,invalid:0,other:0};
  let durationObserved=0;
  for(const f of cap.frames){
    const key=f.status==='tool error'?'toolError':f.status;
    statuses[Object.hasOwn(statuses,key)?key:'other']++;
    if(Number.isFinite(f.durationMs)&&f.durationMs>=0)durationObserved++;
  }
  const coverage=cap.surfaceCoverage;
  if(!['unknown','observed','pagination-observed'].includes(coverage))fail('REVIEW');
  let provenance=null;
  if(format==='mcporter'){
    const p=cap.provenance;
    // Opaque labels are allocated for lifecycle-only servers too. The recording's
    // 1,000-line cap bounds the label, not its 10 reviewable scopes.
    if(typeof p.server!=='string'||!/^server-[1-9][0-9]{0,3}$/.test(p.server)||Number(p.server.slice(7))>1000||!['send','recv'].includes(p.initiator)||p.sessionContinuity!=='unknown')fail('REVIEW');
    provenance={server:p.server,initiator:p.initiator,sessionContinuity:'unknown'};
  }
  // Build by allowlist, not by masking a spread of the capture.
  return {scope:index+1,provenance,frames:cap.frames.length,frameStatuses:statuses,
    durations:{observed:durationObserved,unavailable:cap.frames.length-durationObserved},
    catalog:{coverage,definitions:cap.tools.length},anomalyCount:cap.anomalies.length,
    toolDefinitionViolationCount:cap.inspection.violations.length,heuristicFindingCount:cap.inspection.findings.length,
    outputReviewNoteCount:cap.resultIssues.length,...(summaryVersion===2?{inputReview:inputReviewCounts(cap)}:{})};
}
function writeNew(path,text){
  let fd;try{fd=openSync(path,'wx',0o600)}catch{fail('OUTPUT')}
  try{writeFileSync(fd,text)}catch{fail('INCOMPLETE')}finally{try{closeSync(fd)}catch{fail('INCOMPLETE')}}
}
try{
  const args=process.argv.slice(2);
  if(args.length===1&&(args[0]==='--help'||args[0]==='-h'))process.stdout.write(help);
  else{
    const {input,format,summaryVersion,out}=parse(args);const text=input==='-'?await readStdin():readInput(input);const data=await review(text,format);
    const captures=format==='mcporter'?data.captures:[data];if(!Array.isArray(captures)||captures.length<1||captures.length>10)fail('REVIEW');
    const summary={schema:'mcpscope.capture-summary/'+summaryVersion,format,scopes:captures.map((c,i)=>scope(c,i,format,summaryVersion)),
      note:'Recorded evidence only. An observed catalog need not be complete. Missing timing and session continuity are not inferred. Output review note counts include skipped validation as well as findings; they are not unique failures or conformance evidence. No endpoints contacted or calls replayed.'+(summaryVersion===2?' Request-input counts concern only attributable retained tool-call request rows. Unreported or skipped is not a match or violation. Null counts indicate no attributable verdicts. A valid input verdict does not establish protocol success, valid output, authorization or safe execution.':'')};
    const output=JSON.stringify(summary)+'\n';if(out)writeNew(out,output);else process.stdout.write(output);
  }
}catch(error){
  const code=error instanceof CliError?error.code:'REVIEW';
  process.stderr.write(JSON.stringify({error:code,message:codes[code]})+'\n');process.exitCode=1;
}
