#!/usr/bin/env node
// Passive summary of a caller-selected recording. No server, network client, replay or config discovery.
import {constants,existsSync,openSync,fstatSync,readSync,closeSync,lstatSync,writeFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';

const help = `Offline capture review · Node.js 24+
  node tools/capture-review.mjs <local-input-file> [--format generic|mcporter] [--out <new-summary.json>]
  node tools/capture-review.mjs --help

generic (default): sanitized MCP JSON or JSONL. mcporter: explicit MCPorter NDJSON; no format autodetection.
Reads one regular UTF-8 file up to 1 MiB. Reviews it in a bounded local worker; starts no server.
Writes one count-only JSON summary to stdout or, with --out, to a new file in an existing directory.
No call arguments, names, raw server identifiers, schemas or detailed findings are exported.
Exit 0 means a review was produced, not that a system was audited or safe. Errors exit 1.
Source checkout: build first with bun run build:standalone. The portable folder needs only Node.
`;
const codes={
  USAGE:'Invalid arguments. Use --help for usage.',
  INPUT:'Could not read the selected local regular UTF-8 file within the 1 MiB limit.',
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
  if(!local(args[0])||args.length%2!==1)fail('USAGE');
  const options={format:'generic',out:null},seen=new Set();
  for(let i=1;i<args.length;i+=2){
    const key=args[i],v=args[i+1];
    if(seen.has(key))fail('USAGE');seen.add(key);
    if(key==='--format'&&['generic','mcporter'].includes(v))options.format=v;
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
function scope(cap,index,format){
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
    outputReviewNoteCount:cap.resultIssues.length};
}
function writeNew(path,text){
  let fd;try{fd=openSync(path,'wx',0o600)}catch{fail('OUTPUT')}
  try{writeFileSync(fd,text)}catch{fail('INCOMPLETE')}finally{try{closeSync(fd)}catch{fail('INCOMPLETE')}}
}
try{
  const args=process.argv.slice(2);
  if(args.length===1&&(args[0]==='--help'||args[0]==='-h'))process.stdout.write(help);
  else{
    const {input,format,out}=parse(args);const data=await review(readInput(input),format);
    const captures=format==='mcporter'?data.captures:[data];if(!Array.isArray(captures)||captures.length<1||captures.length>10)fail('REVIEW');
    const summary={schema:'mcpscope.capture-summary/1',format,scopes:captures.map((c,i)=>scope(c,i,format)),
      note:'Recorded evidence only. An observed catalog need not be complete. Missing timing and session continuity are not inferred. Output review note counts include skipped validation as well as findings; they are not unique failures or conformance evidence. No endpoints contacted or calls replayed.'};
    const output=JSON.stringify(summary)+'\n';if(out)writeNew(out,output);else process.stdout.write(output);
  }
}catch(error){
  const code=error instanceof CliError?error.code:'REVIEW';
  process.stderr.write(JSON.stringify({error:code,message:codes[code]})+'\n');process.exitCode=1;
}
