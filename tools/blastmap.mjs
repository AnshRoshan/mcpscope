#!/usr/bin/env node
import fs from 'node:fs';
import {scan,compare,html} from './engine.mjs';
function artifact(path){const stat=fs.statSync(path);if(!stat.isFile()||stat.size>1024*1024)throw Error('Artifact exceeds limits');const value=JSON.parse(fs.readFileSync(path,'utf8'));if(!value||typeof value!=='object'||!Number.isInteger(value.score)||value.score<0||value.score>100||!Array.isArray(value.findings)||value.findings.length>500||!Array.isArray(value.triples)||value.triples.length>1000||!value.coverage)throw Error('Invalid artifact');return value;}
const [cmd,...args]=process.argv.slice(2);
try{
 if(cmd==='scan'){
  const file=args[0];if(!file)throw Error('Usage: node tools/blastmap.mjs scan <config.json> [--out report.html] [--artifact scan.json] [--fail-on high]');
  const stat=fs.statSync(file);if(!stat.isFile()||stat.size>200000)throw Error('Config must be a regular file within 200KB');const raw=fs.readFileSync(file,'utf8');if(Buffer.byteLength(raw)>200000)throw Error('Config exceeds 200KB');
  const report=scan(JSON.parse(raw));
  const out=args.indexOf('--out'), artifact=args.indexOf('--artifact'), fail=args.indexOf('--fail-on');
  if(out>=0){if(!args[out+1])throw Error('Missing --out path');fs.writeFileSync(args[out+1],html(report));}
  if(artifact>=0){if(!args[artifact+1])throw Error('Missing --artifact path');fs.writeFileSync(args[artifact+1],JSON.stringify(report,null,2));}
  console.log(`Review priority ${report.score}/100 · ${report.findings.length} findings · ${report.scoreMath}`);
  console.log(report.coverage.analyzed+'. '+report.coverage.notAnalyzed);
  for(const f of report.findings.slice(0,5))console.log(`${f.severity.toUpperCase()} ${f.title} [${f.fingerprint}]`);
  if(fail>=0){const threshold=args[fail+1];const ranks={low:1,medium:2,high:3,critical:4};if(!ranks[threshold])throw Error('Invalid --fail-on threshold');if(report.findings.some(f=>ranks[f.severity]>=ranks[threshold]))process.exitCode=2;}
 }else if(cmd==='diff'){const [a,b]=args;if(!a||!b)throw Error('Usage: diff <before.json> <after.json>');console.log(JSON.stringify(compare(artifact(a),artifact(b)),null,2));}
 else if(cmd==='report'){const [a,b]=args;if(!a||!b)throw Error('Usage: report <artifact.json> <output.html>');fs.writeFileSync(b,html(artifact(a)));console.log(`Wrote ${b}`);}
 else throw Error('Usage: scan | diff | report. Static only; no config commands are executed.');
}catch(e){console.error(JSON.stringify({error:{code:'SCAN_ERROR',message:'Review failed; check the input format, file limits and output path.'}}));process.exitCode=1;}
