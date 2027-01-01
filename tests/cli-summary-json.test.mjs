import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {scan} from '../tools/engine.mjs';

const cli=fileURLToPath(new URL('../tools/blastmap.mjs',import.meta.url));
const run=(args,options={})=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:5000,...options});
const marker='SYNTHETIC_PRIVATE_SUMMARY_MARKER';
const fixture={mcpServers:{[marker]:{env:{[marker+'_TOKEN']:marker},tools:[{name:'read_email_'+marker},{name:'send_message_'+marker,scope:marker}]}}};
async function scratch(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-summary-test-'));
 try{const config=join(tmp,'config.json');await writeFile(config,JSON.stringify(fixture));await fn(tmp,config);}
 finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-summary-test-'));await rm(target,{recursive:true,force:true});}
}
function summary(result,expected){
 assert.equal(result.status,expected,result.stderr);assert.equal(result.stderr,'');
 assert.equal(result.stdout.trim().split(/\r?\n/).length,1,'stdout must be exactly one JSON record');
 assert.ok(!result.stdout.includes(marker));
 const parsed=JSON.parse(result.stdout);assert.equal(parsed.summaryVersion,1);assert.equal(parsed.gate.exitCode,expected);
 assert.equal(Object.values(parsed.severityCounts).reduce((a,b)=>a+b,0),parsed.findingCount);
 return parsed;
}

test('machine-readable scan summary is count-only and matches intentionally requested detailed artifact',async()=>scratch(async(tmp,config)=>{
 const artifact=join(tmp,'review.json'),page=join(tmp,'review.html');
 const result=run(['scan',config,'--summary-json','--artifact',artifact,'--fail-on','high','--out',page]);
 const parsed=summary(result,2);
 const report=JSON.parse(await readFile(artifact,'utf8'));
 assert.equal(parsed.reportSchemaVersion,report.schemaVersion);assert.equal(parsed.rulesVersion,report.rulesVersion);
 assert.equal(parsed.score,report.score);assert.equal(parsed.findingCount,report.findings.length);
 assert.equal(parsed.declarationCount,report.triples.length);assert.equal(parsed.environmentReferenceCount,report.credentialRefs.length);
 assert.equal(parsed.inferredServers,report.coverage.inferredServers);assert.equal(parsed.coverageTruncated,report.coverage.truncated);
 assert.deepEqual(parsed.gate,{minimumSeverity:'high',outcome:'matched',exitCode:2});
 assert.equal(parsed.severityCounts.high,report.findings.filter(f=>f.severity==='high').length);
 assert.deepEqual(report,JSON.parse(JSON.stringify(scan(fixture))));
 assert.match(await readFile(page,'utf8'),/Review priority/);
 assert.ok(!Object.hasOwn(parsed,'triples')&&!Object.hasOwn(parsed,'findings')&&!Object.hasOwn(parsed,'credentialRefs'));
 assert.match(parsed.note,/not evidence of safety/);
 const plain=run(['scan',config]);assert.equal(plain.status,0);assert.match(plain.stdout,/Review priority/);
 assert.deepEqual(summary(run(['scan',config,'--summary-json']),0).gate,{minimumSeverity:null,outcome:'not-requested',exitCode:0});
}));

test('gate summary distinguishes no match at exact finding cap, inconclusive truncation, and ungated truncation',async()=>scratch(async(tmp,config)=>{
 const exact={mcpServers:Object.fromEntries(Array.from({length:5},(_,i)=>['fixture'+i,{tools:Array.from({length:100},(_,j)=>({name:'fictional_'+j,scope:'fixture'}))}]))};
 await writeFile(config,JSON.stringify(exact));
 const complete=summary(run(['scan',config,'--fail-on','high','--summary-json']),0);
 assert.equal(complete.findingCount,500);assert.equal(complete.coverageTruncated,false);assert.equal(complete.severityCounts.low,500);assert.equal(complete.gate.outcome,'no-match');
 exact.mcpServers.fixture4.tools.push({name:'fictional_extra',scope:'fixture'});await writeFile(config,JSON.stringify(exact));
 const incomplete=summary(run(['scan',config,'--summary-json','--fail-on','high']),3);
 assert.equal(incomplete.findingCount,500);assert.equal(incomplete.coverageTruncated,true);assert.equal(incomplete.gate.outcome,'inconclusive');
 const ungated=summary(run(['scan',config,'--summary-json']),0);assert.equal(ungated.coverageTruncated,true);assert.equal(ungated.gate.outcome,'not-requested');
 const matched=summary(run(['scan',config,'--fail-on','low','--summary-json']),2);assert.equal(matched.coverageTruncated,true);assert.equal(matched.gate.outcome,'matched');
 const human=run(['scan',config,'--fail-on','high']);assert.equal(human.status,3);assert.match(human.stderr,/threshold result is inconclusive/);
}));

test('summary option rejects invalid invocations and failed output never prints success or overwrites existing files',async()=>scratch(async(tmp,config)=>{
 const existing=join(tmp,'occupied.json'),fresh=join(tmp,'fresh.html');await writeFile(existing,'untouched');
 for(const args of [
  ['scan',config,'--summary-json','--summary-json'],['scan',config,'--summary-json','value'],
  ['scan',config,'--artifact','--summary-json'],['scan',config,'--summary-json','--fail-on','invalid'],
  ['scan',config,'--artifact',existing,'--out',fresh,'--summary-json'],['scan',join(tmp,'missing.json'),'--summary-json']
 ]){
  const result=run(args);assert.equal(result.status,1,args.join(' '));assert.equal(result.stdout,'');assert.equal(JSON.parse(result.stderr).error.code,'SCAN_ERROR');
 }
 assert.equal(await readFile(existing,'utf8'),'untouched');await assert.rejects(stat(fresh),{code:'ENOENT'});
 const help=run(['scan','--help']);assert.equal(help.status,0);assert.match(help.stdout,/--summary-json/);
}));

test('late partial output keeps structured stderr, with no success summary',async()=>scratch(async(tmp,config)=>{
 const out=join(tmp,'report.html'),raced=join(tmp,'raced.json'),hook=join(tmp,'race.mjs');
 await writeFile(hook,`import fs from 'node:fs'; const open=fs.openSync; fs.openSync=function(path,flags,...args){if(path===process.env.FIXTURE_LATE_OUTPUT&&flags==='wx'){const fd=open.call(fs,path,'wx');try{fs.writeFileSync(fd,'late fixture');}finally{fs.closeSync(fd);}}return open.call(fs,path,flags,...args);};`);
 const result=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,cli,'scan',config,'--summary-json','--out',out,'--artifact',raced],{encoding:'utf8',timeout:5000,env:{...process.env,FIXTURE_LATE_OUTPUT:raced}});
 assert.equal(result.status,1);assert.equal(result.stdout,'');
 assert.deepEqual(JSON.parse(result.stderr).error.outputs,[{option:'--out',status:'complete'}]);assert.equal(JSON.parse(result.stderr).error.code,'PARTIAL_OUTPUT');
 assert.equal(await readFile(raced,'utf8'),'late fixture');assert.match(await readFile(out,'utf8'),/Review priority/);
}));
test('human output retains count-only HTTP hints while summary stays one fixed record',async()=>scratch(async(tmp,config)=>{
 const remote={mcpServers:{demo:{type:'http',url:'https://fixture.invalid/mcp',headers:{Authorization:'Bearer '+marker},oauthClientId:marker,tools:['*']}}};
 await writeFile(config,JSON.stringify(remote));
 const human=run(['scan',config]);assert.equal(human.status,0,human.stderr);
 assert.match(human.stdout,/HTTP declarations: 1; servers with explicit headers: 1 \(1 entries\); OAuth-related settings: 1/);
 assert.match(human.stdout,/Portable tool selection: 1 wildcard servers/);
 assert.ok(!human.stdout.includes(marker));
 const machine=summary(run(['scan',config,'--summary-json']),0);
 assert.deepEqual(Object.keys(machine).sort(),['summaryVersion','reportSchemaVersion','rulesVersion','score','findingCount','severityCounts','declarationCount','environmentReferenceCount','inferredServers','coverageTruncated','gate','note'].sort());
 assert.equal(machine.score,scan(remote).score);
}));
