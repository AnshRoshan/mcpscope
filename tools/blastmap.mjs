#!/usr/bin/env node
import fs from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {scan,compare,html,VERSION,formatHttpAuthHints} from './engine.mjs';
import {validateArtifact} from './artifact.mjs';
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
function artifact(path){return validateArtifact(JSON.parse(readBoundedUtf8(path,1024*1024)));}
const usage={
 'codex-config':'node tools/blastmap.mjs codex-config <sanitized-mcp.toml>',
 portability:'node tools/blastmap.mjs portability <sanitized-config.json>',
 scan:'node tools/blastmap.mjs scan <config.json> [--artifact <review.json>] [--out <review.html>] [--fail-on <low|medium|high|critical>] [--summary-json]',
 diff:'node tools/blastmap.mjs diff <before.json> <after.json>',
 'diff-report':'node tools/blastmap.mjs diff-report <before.json> <after.json> <output.html>',
 report:'node tools/blastmap.mjs report <artifact.json> <output.html>'
};
const descriptions={
 'codex-config':'Explicit count-only Codex TOML declaration inventory of a sanitized MCP-only excerpt (65,536 UTF-8 bytes, 100 servers). No generic score, effective policy, conversion or endpoint contact.',
 portability:'Count-only JSON preflight against common portable Copilot fields, without identifying the client, resolving values or converting the file. Review-needed exits 0 (not a pass/fail gate).',
 scan:'Review a supported MCP configuration as static JSON. --artifact writes JSON; --out writes HTML. --fail-on applies the chosen minimum severity. --summary-json writes counts and gate status as one JSON object to stdout (no resource, tool or credential names).',
 diff:'Compare findings in two valid JSON artifacts with compatible schema and rules versions. Removed fingerprints are not proof of remediation.',
 'diff-report':'Render a count-only printable comparison of two valid compatible static artifacts. No raw fingerprints, identities or claims of verified remediation.',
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
  lines.push('Usage:',...Object.values(usage).map(v=>'  '+v),'  node tools/blastmap.mjs help [scan|diff|diff-report|report|portability|codex-config]','  node tools/blastmap.mjs --help','  node tools/blastmap.mjs --version','','Choose a command for focused help, e.g. node tools/blastmap.mjs scan --help.');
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
function options(args){
 const out={};
 for(let i=0;i<args.length;){
  const key=args[i++];
  if(Object.hasOwn(out,key))throw Error('Invalid scan option');
  if(key==='--summary-json'){out[key]=true;continue;}
  const value=args[i++];
  if(!['--out','--artifact','--fail-on'].includes(key)||!value||value.startsWith('--'))throw Error('Invalid scan option');
  out[key]=value;
 }
 if(out['--fail-on']&&!Object.hasOwn(ranks,out['--fail-on']))throw Error('Invalid severity threshold');
 return out;
}
function scanGate(report,minimumSeverity){
 if(!minimumSeverity)return {minimumSeverity:null,outcome:'not-requested',exitCode:0};
 if(report.findings.some(f=>ranks[f.severity]>=ranks[minimumSeverity]))return {minimumSeverity,outcome:'matched',exitCode:2};
 if(report.coverage.truncated)return {minimumSeverity,outcome:'inconclusive',exitCode:3};
 return {minimumSeverity,outcome:'no-match',exitCode:0};
}
function scanSummary(report,gate){
 const severityCounts={critical:0,high:0,medium:0,low:0};
 for(const f of report.findings)severityCounts[f.severity]++;
 return {
  summaryVersion:1,reportSchemaVersion:report.schemaVersion,rulesVersion:report.rulesVersion,
  score:report.score,findingCount:report.findings.length,severityCounts,
  declarationCount:report.triples.length,environmentReferenceCount:report.credentialRefs.length,
  inferredServers:report.coverage.inferredServers,coverageTruncated:report.coverage.truncated,
  gate,note:'Counts reflect retained heuristic findings only; absence of a match is not evidence of safety.'
 };
}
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
  const file=args[0];if(!file||file.startsWith('--'))throw Error('Usage: node tools/blastmap.mjs scan <config.json> [--out report.html] [--artifact scan.json] [--fail-on high] [--summary-json]');const opts=options(args.slice(1));
  const raw=readBoundedUtf8(file,200000);
  const report=scan(JSON.parse(raw));
  if(!writeScanOutputs(opts,report))process.exitCode=1;
  else{
   const gate=scanGate(report,opts['--fail-on']);
   if(opts['--summary-json'])console.log(JSON.stringify(scanSummary(report,gate)));
   else{
    console.log(`Review priority ${report.score}/100 · ${report.findings.length} findings · ${report.scoreMath}`);
    console.log(report.coverage.analyzed+'. '+report.coverage.notAnalyzed);
    if(report.coverage.toolSelection){const s=report.coverage.toolSelection;console.log('Portable tool selection: '+s.wildcardServers+' wildcard servers; '+s.namedServers+' named-filter servers ('+s.namedEntries+' entries). Names omitted; capabilities remain unknown.');}
    if(report.coverage.httpAuthHints)console.log(formatHttpAuthHints(report.coverage.httpAuthHints));
    for(const f of report.findings.slice(0,5))console.log(`${f.severity.toUpperCase()} ${f.title} [${f.fingerprint}]`);
    if(gate.exitCode===3)console.error('Review coverage truncated; threshold result is inconclusive.');
   }
   process.exitCode=gate.exitCode;
  }
 }else if(cmd==='codex-config'){
  if(args.length!==1||!args[0]||args[0].startsWith('--'))throw Error('Expected one sanitized MCP TOML excerpt');
  const {reviewCodexToml,CODEX_TOML_LIMIT}=await import('./codex-config-client.mjs');
  const report=await reviewCodexToml(readBoundedUtf8(args[0],CODEX_TOML_LIMIT));
  console.log(JSON.stringify(report,null,2));
 }else if(cmd==='portability'){
  if(args.length!==1||!args[0]||args[0].startsWith('--'))throw Error('Expected one input file');
  const {reviewPortability}=await import('./client-portability.mjs');
  console.log(JSON.stringify(reviewPortability(JSON.parse(readBoundedUtf8(args[0],200000))),null,2));
 }else if(cmd==='diff'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: diff <before.json> <after.json>');const before=artifact(a),after=artifact(b);if(before.schemaVersion!==after.schemaVersion||before.rulesVersion!==after.rulesVersion)throw Error('Incompatible report versions');console.log(JSON.stringify({...compare(before,after),coverageLimited:Boolean(before.coverage.truncated||after.coverage.truncated),note:'Fingerprint drift is not proof of remediation; truncated coverage is incomplete.'},null,2));}
 else if(cmd==='diff-report'){
  const [before,after,output]=args;if(args.length!==3||args.some(arg=>!arg||arg.startsWith('--')))throw Error('Expected two input artifacts and a new output file');
  const {renderComparisonBrief}=await import('./comparison-brief.mjs');
  const document=renderComparisonBrief(artifact(before),artifact(after));
  fs.writeFileSync(output,document,{flag:'wx'});
  console.log('Wrote count-only comparison HTML. Review before sharing.');
 }
 else if(cmd==='report'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: report <artifact.json> <output.html>');fs.writeFileSync(b,html(artifact(a)),{flag:'wx'});console.log(`Wrote ${b}`);}
 else throw Error('Usage: scan | diff | diff-report | report | portability | codex-config. Static only; no config commands are executed.');
}catch(e){console.error(JSON.stringify({error:{code:'SCAN_ERROR',message:'Review failed; check the input format, file limits and output path.'}}));process.exitCode=1;}
