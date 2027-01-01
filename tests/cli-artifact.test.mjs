import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8',timeout:5000});

test('artifact diff and HTML reject malformed evidence without output', {timeout:30000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-artifacts-'));
 try{
  const config=join(tmp,'config.json'),valid=join(tmp,'good.json'),bad=join(tmp,'bad.json');
  await writeFile(config,JSON.stringify({mcpServers:{fictional:{env:{DEMO_TOKEN:'SYNTHETIC_CANARY'},tools:[{name:'read_file'},{name:'send_message'}]}}}));
  assert.equal(run('scan',config,'--artifact',valid).status,0);
  const generated=JSON.parse(await readFile(valid,'utf8'));
  assert.ok(generated.findings.some(f=>f.ruleId==='credential-egress'),'fixture contains a valid synthetic reference');
  assert.equal(run('diff',valid,valid).status,0);assert.equal(run('report',valid,join(tmp,'valid.html')).status,0);
  const cases=[
   ['minimal',{score:0,triples:[],findings:[],coverage:{}}],
   ['invalid-identity',{...generated,findings:generated.findings.map(f=>({...f,fingerprint:undefined}))}],
   ['duplicate-identity',{...generated,findings:[...generated.findings,generated.findings[0]]}],
   ['false-coverage',{...generated,coverage:{...generated.coverage,truncated:'false'}}],
   ['invalid-step',{...generated,findings:generated.findings.map(f=>f.ruleId==='injection-write'?{...f,steps:['0000000000000001','0000000000000002']}:f)}],
   ['invalid-credential-step',{...generated,findings:generated.findings.map(f=>f.ruleId==='credential-egress'?{...f,steps:['0000000000000003',f.steps[1]]}:f)}],
   ['fake-score',{...generated,score:0}],
   ['bad-render-field',{...generated,findings:generated.findings.map(f=>({...f,severity:['high']}))}],
   ['invalid-version',{...generated,schemaVersion:2}],
   ['oversize',' '.repeat(1024*1024+1)]
  ];
  for(const [label,value] of cases){
   await writeFile(bad,typeof value==='string'?value:JSON.stringify(value));
   const output=join(tmp,label+'.html');
   for(const result of [run('diff',valid,bad),run('report',bad,output)]){
    assert.equal(result.status,1,label);assert.equal(result.stdout,'',label);assert.equal(JSON.parse(result.stderr).error.code,'SCAN_ERROR',label);
   }
   await assert.rejects(stat(output),{code:'ENOENT'});
  }
  const empty=join(tmp,'empty-config.json'),emptyArtifact=join(tmp,'empty.json');
  await writeFile(empty,JSON.stringify({mcpServers:{}}));assert.equal(run('scan',empty,'--artifact',emptyArtifact).status,0);assert.equal(run('diff',valid,emptyArtifact).status,0);assert.equal(run('report',emptyArtifact,join(tmp,'empty.html')).status,0);
 }finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-artifacts-'));await rm(target,{recursive:true,force:true});}
});

test('legacy scanner artifact remains readable but cannot produce mixed-version drift output',{timeout:30000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-artifacts-'));
 try{
  const old=join(process.cwd(),'tests/fixtures/static-review-v1.0.0-query.json'),input=join(tmp,'config.json'),current=join(tmp,'current.json');
  await writeFile(input,JSON.stringify({mcpServers:{fictional:{tools:[{name:'read_email',scope:'https://fixture.invalid/path?access_token=FICTIONAL_NOT_A_REAL_TOKEN'},{name:'send_message',scope:'local'}]}}}));
  assert.equal(run('scan',input,'--artifact',current).status,0);
  assert.equal(run('report',old,join(tmp,'historical.html')).status,0);
  assert.equal(run('diff',old,old).status,0);assert.equal(run('diff-report',old,old,join(tmp,'historical-comparison.html')).status,0);
  for(const [i,pair] of [[old,current],[current,old]].entries()){
   const output=join(tmp,'forbidden-'+i+'.html');
   for(const result of [run('diff',...pair),run('diff-report',...pair,output)]){
    assert.equal(result.status,1);assert.equal(result.stdout,'');assert.equal(JSON.parse(result.stderr).error.code,'SCAN_ERROR');
    assert.doesNotMatch(result.stderr,/FICTIONAL_NOT_A_REAL_TOKEN/);
   }
   await assert.rejects(stat(output),{code:'ENOENT'});
  }
 }finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-artifacts-'));await rm(target,{recursive:true,force:true});}
});
