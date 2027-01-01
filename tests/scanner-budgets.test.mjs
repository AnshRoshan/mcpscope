import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,realpath,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {scan} from '../tools/engine.mjs';
import {start} from '../server.mjs';
const fixture=(serverCount,toolsPerServer,makeTool)=>({mcpServers:Object.fromEntries(Array.from({length:serverCount},(_,s)=>['fixture'+s,{tools:Array.from({length:toolsPerServer},(_,t)=>makeTool(s,t))}]))});
const readable=(s,t)=>({name:'get_fixture_'+t,scope:'fixture'});
const unknown=(s,t)=>({name:'fictional_'+t,scope:'fixture'});
const within=()=>fixture(100,10,readable);
const exact=()=>fixture(5,100,unknown);
const over=()=>{const value=exact();value.mcpServers.fixture4.tools.push({name:'fictional_extra',scope:'fixture'});return value;};
const repeated=()=>{const value=exact();value.mcpServers.fixture4.tools.push({name:'fictional_99',scope:'fixture'});return value;};
test('server, declaration, tool and reference caps agree with documented static review bounds',()=>{
 const good=scan(within());
 assert.equal(good.triples.length,1000);assert.equal(good.coverage.truncated,false);
 assert.equal(good.findings.length,0);
 const extra=within();extra.mcpServers.fixture0.tools.push({name:'get_extra',scope:'fixture'});
 assert.throws(()=>scan(extra),/Graph limit/);
 const derived=within();derived.mcpServers.fixture0.url='https://fixture.invalid';
 assert.throws(()=>scan(derived),/Graph limit/,'derived remote declaration also consumes graph budget');
 assert.throws(()=>scan(fixture(101,1,readable)),/Server limit/);
 assert.throws(()=>scan(fixture(1,201,readable)),/Invalid tool declarations/);
 const env=(n)=>({mcpServers:{fixture:{env:Object.fromEntries(Array.from({length:n},(_,i)=>['FIELD_'+i,'fictional']))}}});
 assert.equal(scan(env(500)).credentialRefs.length,500);
 assert.throws(()=>scan(env(501)),/Graph limit/);
});
test('exact cap and repeated candidates are complete; first omitted distinct finding marks truncation',()=>{
 const a=scan(exact()),b=scan(repeated()),c=scan(over());
 for(const report of [a,b,c]){
  assert.equal(report.findings.length,500);assert.ok(report.findings.every(f=>f.severity==='low'));assert.equal(report.score,100);
 }
 assert.equal(a.coverage.truncated,false);assert.equal(b.coverage.truncated,false);
 assert.deepEqual(a.findings,b.findings,'repeated evidence must not count as omitted distinct finding');
 assert.equal(c.coverage.truncated,true);
 assert.deepEqual(a.findings,c.findings,'cap keeps the first 500 distinct static findings');
});
test('cross-rule phases continue at exact cap until a distinct extra finding is observed',()=>{
 const data={mcpServers:{fixture:{tools:[
  ...Array.from({length:25},(_,i)=>({name:'read_file_'+i,scope:'fixture'})),
  ...Array.from({length:20},(_,i)=>({name:'send_message_'+i,scope:'fixture'}))
 ]}}};
 const a=scan(data);assert.equal(a.findings.length,500);assert.equal(a.coverage.truncated,false);
 assert.ok(a.findings.every(f=>f.ruleId==='injection-write'));
 data.mcpServers.fixture.tools.push({name:'read_file_24',scope:'fixture'});
 assert.equal(scan(data).coverage.truncated,false);
 data.mcpServers.fixture.tools.push({name:'unknown_extra',scope:'fixture'});
 assert.equal(scan(data).coverage.truncated,true);
});
test('bounded dense paths do not exceed finding or declaration caps',()=>{
 const data=fixture(5,200,(s,t)=>({name:t<100?'read_file_'+t:'send_message_'+t,scope:'fixture'}));
 assert.ok(Buffer.byteLength(JSON.stringify(data))<200000);
 const r=scan(data);assert.equal(r.triples.length,1000);assert.equal(r.findings.length,500);assert.equal(r.coverage.truncated,true);
 assert.ok(r.findings.every(f=>f.severity==='high'));
});
test('CLI high-severity gate distinguishes exactly 500 complete low findings from incomplete review',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-budget-test-'));
 try{
  let n=0;
  for(const [data,expected] of [[exact(),0],[repeated(),0],[over(),3]]){
   const config=join(tmp,`config-${++n}.json`),report=join(tmp,`report-${n}.json`);
   await writeFile(config,JSON.stringify(data));
   const run=spawnSync(process.execPath,['tools/blastmap.mjs','scan',config,'--fail-on','high','--artifact',report],{encoding:'utf8'});
   assert.equal(run.status,expected,run.stderr);
   const parsed=JSON.parse(await readFile(report,'utf8'));assert.equal(parsed.findings.length,500);
   assert.equal(parsed.coverage.truncated,expected===3);
   const rendered=spawnSync(process.execPath,["tools/blastmap.mjs","report",report,join(tmp,"rendered-"+n+".html")],{encoding:"utf8"});assert.equal(rendered.status,0,rendered.stderr);
   const compared=spawnSync(process.execPath,["tools/blastmap.mjs","diff",report,report],{encoding:"utf8"});assert.equal(compared.status,0,compared.stderr);
  }
 }finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-budget-test-'));
  await rm(target,{recursive:true,force:true});
 }
});
test('loopback worker returns exact near-cap accounting and fails over-limit graph',async()=>{
 const app=await start(0),base='http://127.0.0.1:'+app.address().port;
 const send=async(data)=>await fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(data)});
 try{
  for(const [data,triples,findings,truncated] of [[within(),1000,0,false],[exact(),500,500,false],[over(),501,500,true],[fixture(5,200,(s,t)=>({name:t<100?'read_file':'send_message',scope:'fixture'})),1000,25,false]]){
   const result=await send(data);assert.equal(result.status,200);const r=await result.json();
   assert.equal(r.triples.length,triples);assert.equal(r.findings.length,findings);assert.equal(r.coverage.truncated,truncated);
  }
  const data=within();data.mcpServers.fixture0.tools.push({name:'get_extra',scope:'fixture'});
  const refused=await send(data);assert.equal(refused.status,400);assert.equal((await send({mcpServers:{}})).status,200);
 }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});
