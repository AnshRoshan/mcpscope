import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdtemp,stat,rename,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename,dirname,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const generic=join(root,'docs/examples/capture.json'),recording=join(root,'docs/examples/mcporter.ndjson');
const cli=join(root,'tools/capture-review.mjs');
const node=(args,opts={})=>spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:20000,...opts});
const run=(args,opts)=>node([cli,...args],opts);
function ok(r){assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return JSON.parse(r.stdout)}
function failure(r,code,canary){assert.equal(r.error,undefined);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.equal(JSON.parse(r.stderr).error,code);if(canary)assert.ok(!r.stderr.includes(canary));}
async function scratch(fn){
  const dir=await mkdtemp(join(tmpdir(),'mcpscope-capture-cli-'));
  try{await fn(dir)}finally{
    const target=await realpath(dir),parent=await realpath(tmpdir()),rel=relative(parent,target);
    assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-capture-cli-'));
    await rm(target,{recursive:true,force:true});
  }
}

test('actual generic file yields a single low-disclosure summary with incomplete coverage and absent timing',()=>{
  const r=run([generic]),s=ok(r);assert.equal(s.schema,'mcpscope.capture-summary/1');assert.equal(s.format,'generic');
  assert.equal(s.scopes.length,1);const g=s.scopes[0];assert.equal(g.provenance,null);assert.equal(g.frames,3);
  assert.deepEqual(g.durations,{observed:2,unavailable:1});assert.deepEqual(g.catalog,{coverage:'pagination-observed',definitions:2});assert.equal(g.frameStatuses.pending,1);
  assert.equal(g.frameStatuses.ok,2);assert.equal(g.outputReviewNoteCount,0);
  for(const raw of ['read_ticket','lookup_ticket','2027-01','nextCursor','arguments',generic])assert.ok(!r.stdout.includes(raw));
});
test('recorded fixture keeps independent scopes, unknown continuity, schema issue distinct from protocol errors',()=>{
  const r=run([recording,'--format','mcporter']),s=ok(r);assert.deepEqual(s.scopes.map(c=>c.frames),[2,3,1]);
  assert.deepEqual(s.scopes.map(c=>c.provenance),[
    {server:'server-1',initiator:'send',sessionContinuity:'unknown'},
    {server:'server-2',initiator:'send',sessionContinuity:'unknown'},
    {server:'server-1',initiator:'recv',sessionContinuity:'unknown'}]);
  assert.deepEqual(s.scopes.map(c=>c.outputReviewNoteCount),[0,1,0]);assert.ok(s.scopes.every(c=>c.frameStatuses.error===0));
  assert.deepEqual(s.scopes[2].catalog,{coverage:'unknown',definitions:0});
  for(const raw of ['fictional-alpha','fictional-beta','read_note','structuredContent','Fictional note',recording])assert.ok(!r.stdout.includes(raw));
});
test('output review notes count skipped validation separately from recorded protocol outcomes',async()=>scratch(async dir=>{
  const file=join(dir,'ambiguous.json'),tool={name:'fictional',inputSchema:{type:'object'},outputSchema:{type:'object'}};
  const capture=[{tools:[tool,tool]},{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fictional'}},{jsonrpc:'2.0',id:1,result:{structuredContent:{}}}];
  await writeFile(file,JSON.stringify(capture));const summary=ok(run([file])),scope=summary.scopes[0];
  assert.equal(scope.frameStatuses.ok,1);assert.equal(scope.frameStatuses.error,0);assert.equal(scope.outputReviewNoteCount,1);
  assert.match(summary.note,/include skipped validation/);assert.match(summary.note,/not unique failures or conformance evidence/);
}));
test('opaque recorder alias can exceed the scope count when earlier servers have only lifecycle evidence',async()=>scratch(async dir=>{
  const file=join(dir,'lifecycle-only.ndjson'),ts='2027-01-01T00:00:00.000Z';
  const lifecycle=Array.from({length:11},(_,i)=>({jsonrpc:'2.0',method:'$transport/start',_meta:{dir:'lifecycle',server:'SYNTHETIC_LIFECYCLE_'+i,ts}}));
  const rpc=[{jsonrpc:'2.0',id:1,method:'tools/list',_meta:{dir:'send',server:'SYNTHETIC_ONLY_CATALOG',ts}},{jsonrpc:'2.0',id:1,result:{tools:[]},_meta:{dir:'recv',server:'SYNTHETIC_ONLY_CATALOG',ts}}];
  await writeFile(file,[...lifecycle,...rpc].map(row=>JSON.stringify(row)).join('\n'));
  const r=run([file,'--format','mcporter']),summary=ok(r);assert.equal(summary.scopes.length,1);
  assert.deepEqual(summary.scopes[0].provenance,{server:'server-12',initiator:'send',sessionContinuity:'unknown'});
  assert.deepEqual(summary.scopes[0].catalog,{coverage:'observed',definitions:0});assert.doesNotMatch(r.stdout,/SYNTHETIC_LIFECYCLE|SYNTHETIC_ONLY_CATALOG/);
}));
test('strict local input, invalid format and malformed records emit no file paths or data',async()=>scratch(async dir=>{
  const marker='SYNTHETIC_PRIVATE_INPUT',input=join(dir,marker+'.txt');
  await writeFile(input,'{"'+marker+'":');failure(run([input]),'REVIEW',marker);
  await writeFile(input,Buffer.from([0x7b,0xff,0x7d]));failure(run([input]),'INPUT',marker);
  await writeFile(input,Buffer.alloc(1024*1024+1,32));failure(run([input]),'INPUT',marker);
  failure(run([dir]),'INPUT');failure(run(['https://example.invalid/'+marker]),'USAGE',marker);
  failure(run([generic,'--format','auto']),'USAGE');failure(run([generic,'--format','generic','--format','generic']),'USAGE');
  failure(run([generic,'--format','mcporter']),'REVIEW');
}));
test('rejects privacy echo from free text, validator warnings and user-selected names even in paths',async()=>scratch(async dir=>{
  const marker='SYNTHETIC_PRIVATE_MARKER',f=join(dir,marker+'.json');
  const payload=[{name:marker,description:marker,inputSchema:{type:'object',properties:{[marker]:{type:'string',format:marker}}}}];
  await writeFile(f,JSON.stringify(payload));const r=run([f]);const s=ok(r);assert.equal(s.scopes[0].catalog.definitions,1);assert.ok(!r.stdout.includes(marker));assert.ok(!r.stderr.includes(marker));
}));
test('optional output is exactly stdout bytes written exclusively, never overwrites input or an existing summary',async()=>scratch(async dir=>{
  const path=join(dir,'out.json'),input=join(dir,'input.json');await writeFile(input,'{"tools":[]}');const expected=run([input]);
  const empty=ok(expected);assert.deepEqual(empty.scopes[0].catalog,{coverage:'observed',definitions:0});
  const r=run([input,'--out',path]);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'');assert.equal(r.stderr,'');assert.equal(await readFile(path,'utf8'),expected.stdout);
  failure(run([input,'--out',path]),'OUTPUT');failure(run([input,'--out',input]),'OUTPUT');
  assert.equal(await readFile(path,'utf8'),expected.stdout);assert.equal(await readFile(input,'utf8'),'{"tools":[]}');
  const missing=join(dir,'missing','summary.json');failure(run([input,'--out',missing]),'OUTPUT');
}));
test('standalone package integrity and actual Node-only CLI need neither source tree, server process nor dependencies',async()=>scratch(async dir=>{
  const out=join(dir,'portable');const made=node(['scripts/package-standalone.mjs','--out',out]);assert.equal(made.status,0,made.stderr);
  const checked=node([join(out,'verify-package.mjs')],{cwd:dir});assert.equal(checked.status,0,checked.stderr);
  assert.match(await readFile(join(out,'START-HERE.md'),'utf8'),/tools\/capture-review\.mjs/);
  const manifest=JSON.parse(await readFile(join(out,'FILES.sha256.json'),'utf8'));assert.ok(manifest['tools/capture-review.mjs']);
  await assert.rejects(stat(join(out,'node_modules')),{code:'ENOENT'});await assert.rejects(stat(join(out,'src/lib/analysis.ts')),{code:'ENOENT'});await assert.rejects(stat(join(out,'package.json')),{code:'ENOENT'});
  // The CLI must not import, require or start the loopback server.
  await rename(join(out,'server.mjs'),join(out,'server.disabled'));
  const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
  const result=node([join(out,'tools/capture-review.mjs'),recording,'--format','mcporter'],{cwd:dir,env});
  const packed=ok(result);assert.deepEqual(packed,ok(run([recording,'--format','mcporter'])));
  const historical=join(root,'docs/examples/legacy-batch.jsonl');
  const batch=ok(node([join(out,'tools/capture-review.mjs'),historical],{cwd:dir,env}));
  assert.deepEqual(batch,ok(run([historical])));assert.equal(batch.scopes[0].frames,4);assert.equal(batch.scopes[0].frameStatuses.ok,4);
  assert.deepEqual(batch.scopes[0].durations,{observed:4,unavailable:0});assert.deepEqual(batch.scopes[0].catalog,{coverage:'observed',definitions:1});
  assert.equal(batch.scopes[0].outputReviewNoteCount,1);assert.doesNotMatch(JSON.stringify(batch),/read_note|structuredContent/);
  await rename(join(out,'review-worker.mjs'),join(out,'review-worker.disabled'));
  failure(node([join(out,'tools/capture-review.mjs'),generic],{cwd:dir,env}),'WORKER');
}));
