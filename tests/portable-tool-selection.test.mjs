import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scan,html} from '../tools/engine.mjs';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('portable wildcard and named filters remain unknown and omit every name',()=>{
 const fixture={mcpServers:{one:{tools:['*']},two:{tools:['delete_SENSITIVE_FIXTURE','read_SENSITIVE_FIXTURE']}}};
 const report=scan(fixture);
 assert.equal(report.coverage.inferredServers,2);
 assert.deepEqual(report.coverage.toolSelection,{wildcardServers:1,namedServers:1,namedEntries:2});
 assert.equal(report.triples.length,2);
 assert.ok(report.triples.every(t=>t.origin==='inferred'&&t.action==='unknown'&&!t.toolName));
 assert.ok(report.findings.every(f=>f.ruleId==='unknown-tool'));
 assert.ok(!JSON.stringify(report).includes('SENSITIVE_FIXTURE'));
 assert.ok(!html(report).includes('SENSITIVE_FIXTURE'));
 assert.match(html(report),/Filters are not observed tools or verified permissions/);
});
test('object catalogs and ambiguous empty array preserve prior semantics',()=>{
 const report=scan({mcpServers:{catalog:{tools:[{name:'delete_file'}]},empty:{tools:[]}}});
 assert.equal(report.coverage.inferredServers,1);
 assert.equal(report.coverage.toolSelection,undefined);
 assert.ok(report.triples.some(t=>t.origin==='declared'&&t.toolName==='delete_file'));
});
test('ambiguous, unsupported or oversized portable selections refuse',()=>{
 for(const tools of [['*','read_file'],['read_file','read_file'],['read_file',null],['read_file',{name:'read_file'}],[' '],[' * '],Array.from({length:201},(_,i)=>'read_'+i)])assert.throws(()=>scan({mcpServers:{fixture:{tools}}}));
 assert.throws(()=>scan({servers:{fixture:{tools:['*']}}}));
});
test('CLI artifact, HTML and diff retain counts only, validate optional metadata, accept old artifacts',async()=>{
 const p=await mkdtemp(join(tmpdir(),'mcpscope-selection-test-'));
 const paths=['cfg','new','old','html','bad'].map(x=>join(p,x));
 const [cfg,artifact,old,page,bad]=paths;
 const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8'});
 try{
  const fixture={mcpServers:{fixture:{tools:['private_fixture_name']}}};
  await writeFile(cfg,JSON.stringify(fixture));
  const result=run('scan',cfg,'--artifact',artifact,'--out',page);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/named-filter servers \(1 entries\)/);
  assert.ok(!result.stdout.includes('private_fixture_name'));
  const report=JSON.parse(await readFile(artifact,'utf8'));
  assert.deepEqual(report,JSON.parse(JSON.stringify(scan(fixture))));
  assert.ok(!(await readFile(page,'utf8')).includes('private_fixture_name'));
  const previous=scan({mcpServers:{fixture:{}}});
  await writeFile(old,JSON.stringify(previous));
  assert.equal(run('diff',old,artifact).status,0);
  for(const invalid of [{wildcardServers:0,namedServers:1,namedEntries:201},{wildcardServers:1,namedServers:1,namedEntries:1},{wildcardServers:0,namedServers:1,namedEntries:1,raw:'private_fixture_name'}]){
   report.coverage.toolSelection=invalid;await writeFile(bad,JSON.stringify(report));
   assert.equal(run('diff',old,bad).status,1);
  }
 }finally{for(const path of paths)await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});await rmdir(p);}
});