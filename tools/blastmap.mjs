#!/usr/bin/env node
import fs from 'node:fs';
import {scan,compare,html} from './engine.mjs';
const readUtf8=path=>new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(path));
function artifact(path){const stat=fs.statSync(path);if(!stat.isFile()||stat.size>1024*1024)throw Error('Artifact exceeds limits');const value=JSON.parse(readUtf8(path));if(!value||typeof value!=='object'||!Number.isInteger(value.score)||value.score<0||value.score>100||!Array.isArray(value.findings)||value.findings.length>500||!Array.isArray(value.triples)||value.triples.length>1000||!value.coverage)throw Error('Invalid artifact');return value;}
const [cmd,...args]=process.argv.slice(2);
const ranks={low:1,medium:2,high:3,critical:4};
function options(args){const out={};for(let i=0;i<args.length;i+=2){const key=args[i];const value=args[i+1];if(!['--out','--artifact','--fail-on'].includes(key)||!value||value.startsWith('--')||Object.hasOwn(out,key))throw Error('Invalid scan option');out[key]=value;}if(out['--fail-on']&&!Object.hasOwn(ranks,out['--fail-on']))throw Error('Invalid severity threshold');return out;}
try{
 if(cmd==='scan'){
  const file=args[0];if(!file||file.startsWith('--'))throw Error('Usage: node tools/blastmap.mjs scan <config.json> [--out report.html] [--artifact scan.json] [--fail-on high]');const opts=options(args.slice(1));
  const stat=fs.statSync(file);if(!stat.isFile()||stat.size>200000)throw Error('Config must be a regular file within 200KB');const raw=readUtf8(file);if(Buffer.byteLength(raw)>200000)throw Error('Config exceeds 200KB');
  const report=scan(JSON.parse(raw));
  if(opts['--out'])fs.writeFileSync(opts['--out'],html(report),{flag:'wx'});
  if(opts['--artifact'])fs.writeFileSync(opts['--artifact'],JSON.stringify(report,null,2),{flag:'wx'});
  console.log(`Review priority ${report.score}/100 · ${report.findings.length} findings · ${report.scoreMath}`);
  console.log(report.coverage.analyzed+'. '+report.coverage.notAnalyzed);
  for(const f of report.findings.slice(0,5))console.log(`${f.severity.toUpperCase()} ${f.title} [${f.fingerprint}]`);
  if(opts['--fail-on']){if(report.findings.some(f=>ranks[f.severity]>=ranks[opts['--fail-on']]))process.exitCode=2;else if(report.coverage.truncated){console.error('Review coverage truncated; threshold result is inconclusive.');process.exitCode=3;}}
 }else if(cmd==='diff'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: diff <before.json> <after.json>');const before=artifact(a),after=artifact(b);if(before.schemaVersion!==after.schemaVersion||before.rulesVersion!==after.rulesVersion)throw Error('Incompatible report versions');console.log(JSON.stringify({...compare(before,after),coverageLimited:Boolean(before.coverage.truncated||after.coverage.truncated),note:'Fingerprint drift is not proof of remediation; truncated coverage is incomplete.'},null,2));}
 else if(cmd==='report'){const [a,b]=args;if(args.length!==2||!a||!b)throw Error('Usage: report <artifact.json> <output.html>');fs.writeFileSync(b,html(artifact(a)),{flag:'wx'});console.log(`Wrote ${b}`);}
 else throw Error('Usage: scan | diff | report. Static only; no config commands are executed.');
}catch(e){console.error(JSON.stringify({error:{code:'SCAN_ERROR',message:'Review failed; check the input format, file limits and output path.'}}));process.exitCode=1;}
