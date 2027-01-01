#!/usr/bin/env node
import fs from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {scan,compare,html,VERSION} from './engine.mjs';
function readBoundedUtf8(path,limit){
 const stat=fs.statSync(path);if(!stat.isFile()||stat.size>limit)throw Error('Input file exceeds limits');
 // Recheck the opened file and read at most limit + 1 bytes, even if it grows after stat.
 // Nonblocking open on supporting platforms avoids waiting on a FIFO substituted between stat and open.
 const fd=fs.openSync(path,fs.constants.O_RDONLY|(fs.constants.O_NONBLOCK??0));let bytes=0;
 try{
  const opened=fs.fstatSync(fd);if(!opened.isFile()||opened.size>limit)throw Error('Input file exceeds limits');
  const buffer=Buffer.alloc(limit+1);
  while(bytes<buffer.length){const n=fs.readSync(fd,buffer,bytes,buffer.length-bytes,null);if(n===0)break;bytes+=n;}
  if(bytes>limit)throw Error('Input file exceeds limits');
  return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,bytes));
 }finally{fs.closeSync(fd);}
}
function artifact(path){
 const value=JSON.parse(readBoundedUtf8(path,1024*1024));
 const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const bounded=(v,max,min=1)=>typeof v==='string'&&v.length>=min&&v.length<=max;
 const integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
 const fingerprint=v=>typeof v==='string'&&/^[a-f0-9]{16}$/.test(v);
 const array=(v,max)=>Array.isArray(v)&&v.length<=max;
 const invalid=()=>{throw Error('Invalid artifact');};
 if(!record(value)||value.schemaVersion!==1||!bounded(value.rulesVersion,64)||!integer(value.score,100)||!bounded(value.scoreMath,4096)||!array(value.findings,500)||!array(value.triples,1000)||!array(value.credentialRefs,500)||!record(value.coverage))invalid();
 const coverage=value.coverage;
 if(!bounded(coverage.analyzed,2048)||!bounded(coverage.notAnalyzed,2048)||!integer(coverage.inferredServers,100)||typeof coverage.truncated!=='boolean'||(coverage.truncated&&value.findings.length!==500))invalid();
 if(coverage.toolSelection!==undefined){
  const s=coverage.toolSelection;
  if(!record(s)||Object.keys(s).length!==3||!integer(s.wildcardServers,100)||!integer(s.namedServers,100)||!integer(s.namedEntries,20000)||s.wildcardServers+s.namedServers<1||s.wildcardServers+s.namedServers>coverage.inferredServers||s.namedEntries<s.namedServers||s.namedEntries>s.namedServers*200)invalid();
 }
 const ids=new Set();
 for(const t of value.triples){
  if(!record(t)||!fingerprint(t.id)||t.subject!=='agent'||!['read','write','send','delete','network','unknown'].includes(t.action)||!bounded(t.resource,512)||!bounded(t.scope,512,0)||!['declared','inferred'].includes(t.origin)||(t.toolName!==undefined&&!bounded(t.toolName,512))||(t.annotation!==undefined&&t.annotation!=='readOnlyHint:true'))invalid();
  ids.add(t.id);
 }
 const credentialIds=new Set();const {createHash}=process.getBuiltinModule('node:crypto');
 for(const ref of value.credentialRefs){
  if(!record(ref)||!bounded(ref.server,512,0)||!bounded(ref.name,512,0)||!['credential','environment'].includes(ref.kind)||ref.lifetime!=='unknown')invalid();
  if(ref.kind==='credential')credentialIds.add(createHash('sha256').update(`credential:${ref.server}:${ref.name}`).digest('hex').slice(0,16));
 }
 const weights={critical:25,high:15,medium:7,low:2};const fingerprints=new Set();const parts=[];
 for(const f of value.findings){
  if(!record(f)||!fingerprint(f.fingerprint)||fingerprints.has(f.fingerprint)||typeof f.severity!=='string'||!Object.hasOwn(weights,f.severity)||!bounded(f.ruleId,128)||!bounded(f.title,1024)||!bounded(f.owasp,128)||!bounded(f.category,128)||!bounded(f.remediation,2048)||!bounded(f.status,128)||!array(f.steps,2)||!f.steps.length||!f.steps.every(fingerprint)||!record(f.scoreParts)||!integer(f.scoreParts.reach,2)||f.scoreParts.reach!==f.steps.length||!integer(f.scoreParts.capability,100)||!integer(f.scoreParts.credential,100))invalid();
  // The first step of credential-egress is a synthetic credential reference, not a tool triple.
  if(f.steps.some((id,index)=>!ids.has(id)&&!(f.ruleId==='credential-egress'&&index===0&&f.steps.length===2&&credentialIds.has(id))))invalid();
  fingerprints.add(f.fingerprint);parts.push(weights[f.severity]);
 }
 const calculated=Math.min(100,parts.reduce((sum,n)=>sum+n,0));
 if(value.score!==calculated||value.scoreMath!==`min(100, ${parts.join(' + ')||'0'}) = ${calculated}`)invalid();
 return value;
}
const usage={
 scan:'node tools/blastmap.mjs scan <config.json> [--artifact <review.json>] [--out <review.html>] [--fail-on <low|medium|high|critical>]',
 diff:'node tools/blastmap.mjs diff <before.json> <after.json>',
 report:'node tools/blastmap.mjs report <artifact.json> <output.html>'
};
const descriptions={
 scan:'Review a supported MCP configuration as static JSON. --artifact writes JSON; --out writes HTML. --fail-on applies the chosen minimum severity.',
 diff:'Compare findings in two valid JSON artifacts with compatible schema and rules versions. Removed fingerprints are not proof of remediation.',
 report:'Render a valid JSON review artifact as local HTML.'
};
const limits='Limits: configuration 200,000 UTF-8 bytes, 100 servers, 200 tools per server, 1,000 declarations, 500 credential/environment references and 500 distinct findings. Diff/report artifacts: 1 MiB each.';
const exitCodes=`Exit codes:
  0  Successful operation, help or version. With --fail-on: no matching finding and complete coverage.
  1  Invalid invocation, input, limits or operation/output failure.
  2  Scan with --fail-on found at least one matching severity.
  3  Scan with --fail-on found no matching severity in retained findings, but coverage was truncated (inconclusive).
Without --fail-on, a completed scan returns 0 even when findings exist or coverage is truncated.`;
const scope='Static, local and heuristic only. Declared MCP commands are not executed, configured endpoints are not contacted, and no calls are replayed. Masking is incomplete; use sanitized inputs and inspect exports. Findings and scores are not security certification.';
const output='Use distinct new output filenames in existing directories; existing files are not overwritten. Two scan outputs are not an atomic transaction.';
function help(command){
 const lines=['MCPscope | Blastmap static configuration CLI (Node.js 24+)',''];
 if(command){
  lines.push('Usage: '+usage[command],'',descriptions[command]);
 }else{
  lines.push('Usage:',...Object.values(usage).map(v=>'  '+v),'  node tools/blastmap.mjs help [scan|diff|report]','  node tools/blastmap.mjs --help','  node tools/blastmap.mjs --version','','Choose a command for focused help, e.g. node tools/blastmap.mjs scan --help.');
 }
 lines.push('',limits,output,'',exitCodes,'',scope,'','Portable workbench (prebuilt extracted folder, Node.js only):','  node server.mjs','  Open http://127.0.0.1:4317 in your browser; stop with Ctrl+C.','  Optional fresh-package integrity check: node verify-package.mjs (not a signature).','  Source checkout (Bun needed for build): bun install --frozen-lockfile --ignore-scripts','  bun run build:standalone; then node server.mjs.');
 return lines.join('\n');
}
// A source checkout has package.json; the portable packager writes the same package
// version in the START-HERE.md heading and deliberately ships no package.json.
// Report the scanner rules version independently; never invent a release tag.
const validVersion=v=>typeof v==='string'&&v.length<=64&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(v);
function boundedMetadata(relativePath){
 try{
  return readBoundedUtf8(new URL(relativePath,import.meta.url),65536);
 }catch{return undefined;}
}
function version(){
 let release;
 try{const meta=JSON.parse(boundedMetadata('../package.json')??'null');if(meta?.name==='mcpscope'&&validVersion(meta.version))release=meta.version;}catch{/* optional metadata */}
 if(!release){
  const match=boundedMetadata('../START-HERE.md')?.match(/^# MCPscope local workbench ([^\r\n]+)\r?\n/);
  if(validVersion(match?.[1]))release=match[1];
 }
 return `MCPscope package ${release??'version unavailable'} (scanner rules ${VERSION})`;
}
const [cmd,...args]=process.argv.slice(2);
const ranks={low:1,medium:2,high:3,critical:4};
function options(args){const out={};for(let i=0;i<args.length;i+=2){const key=args[i];const value=args[i+1];if(!['--out','--artifact','--fail-on'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(out,key))throw Error('Invalid scan option');out[key]=value;}if(out['--fail-on']&&!Object.hasOwn(ranks,out['--fail-on']))throw Error('Invalid severity threshold');return out;}
function writeScanOutputs(opts,report){
 const outputs=[];
 if(opts['--out'])outputs.push({option:'--out',path:opts['--out'],data:html(report)});
 if(opts['--artifact'])outputs.push({option:'--artifact',path:opts['--artifact'],data:JSON.stringify(report,null,2)});
 const targets=new Set();
 for(const {path} of outputs){
  // Both destinations must be available before either output is opened. Dangling links count as occupied.
  try{fs.lstatSync(path);throw Error('Output already exists');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(path.endsWith('/')||(process.platform==='win32'&&path.endsWith('\\')))throw Error('Output must be a file path');
  const parent=fs.realpathSync(dirname(path));if(!fs.statSync(parent).isDirectory())throw Error('Output parent must be a directory');
  const target=join(parent,basename(path));const identity=process.platform==='win32'?target.toLowerCase():target;
  if(targets.has(identity))throw Error('Output paths must be distinct');targets.add(identity);
 }
 const created=[];
 try{
  for(const output of outputs){
   // Exclusive create still guards against changes after preflight; outputs are not a two-file transaction.
   const fd=fs.openSync(output.path,'wx');const state={option:output.option,status:'possibly-incomplete'};created.push(state);
   try{fs.writeFileSync(fd,output.data);}finally{fs.closeSync(fd);}
   state.status='complete';
  }
 }catch(error){
  if(!created.length)throw error;
  console.error(JSON.stringify({error:{code:'PARTIAL_OUTPUT',message:'Scan output could not be completed. Created outputs were not deleted; inspect them or choose new filenames.',outputs:created}}));
  return false;
 }
 return true;
}
try{
 if(cmd===undefined||(['--help','-h','help'].includes(cmd)&&args.length===0))console.log(help());
 else if(cmd==='help'&&args.length===1&&Object.hasOwn(usage,args[0]))console.log(help(args[0]));
 else if(Object.hasOwn(usage,cmd)&&args.length===1&&['--help','-h'].includes(args[0]))console.log(help(cmd));
 else if(['--version','-V','-v','version'].includes(cmd)&&args.length===0)console.log(version());
 else if(cmd==='scan'){
  const file=args[0];if(!file||file.startsWith('--'))throw Error('Usage: node tools/blastmap.mjs scan <config.json> [--out report.html] [--artifact scan.json] [--fail-on high]');const opts=options(args.slice(1));
  const raw=readBoundedUtf8(file,200000);
  const report=scan(JSON.parse(raw));
  if(!writeScanOutputs(opts,report))process.exitCode=1;
  else{
  console.log(`Review priority ${report.score}/100 · ${report.findings.length} findings · ${report.scoreMath}`);
  console.log(report.coverage.analyzed+'. '+report.coverage.notAnalyzed);
  if(report.coverage.toolSelection){const s=report.coverage.toolSelection;console.log('Portable tool selection: '+s.wildcardServers+' wildcard servers; '+s.namedServers+' named-filter servers ('+s.namedEntries+' entries). Names omitted; capabilities remain unknown.');}
  for(const f of report.findings.slice(0,5))console.log(`${f.severity.toUpperCase()} ${f.title} [${f.fingerprint}]`);
  if(opts['--fail-on']){if(report.findings.some(f=>ranks[f.severity]>=ranks[opts['--fail-on']]))process.exitCode=2;else if(report.coverage.truncated){console.error('Review coverage truncated; threshold result is inconclusive.');process.exitCode=3;}}
  }
 }else if(cmd==='diff'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: diff <before.json> <after.json>');const before=artifact(a),after=artifact(b);if(before.schemaVersion!==after.schemaVersion||before.rulesVersion!==after.rulesVersion)throw Error('Incompatible report versions');console.log(JSON.stringify({...compare(before,after),coverageLimited:Boolean(before.coverage.truncated||after.coverage.truncated),note:'Fingerprint drift is not proof of remediation; truncated coverage is incomplete.'},null,2));}
 else if(cmd==='report'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: report <artifact.json> <output.html>');fs.writeFileSync(b,html(artifact(a)),{flag:'wx'});console.log(`Wrote ${b}`);}
 else throw Error('Usage: scan | diff | report. Static only; no config commands are executed.');
}catch(e){console.error(JSON.stringify({error:{code:'SCAN_ERROR',message:'Review failed; check the input format, file limits and output path.'}}));process.exitCode=1;}
