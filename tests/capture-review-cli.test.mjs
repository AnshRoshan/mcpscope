import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdtemp,mkdir,stat,rename,rm,realpath,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename,dirname,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const generic=join(root,'docs/examples/capture.json'),recording=join(root,'docs/examples/mcporter.ndjson');
const cli=join(root,'tools/capture-review.mjs');
const historical=join(root,'docs/examples/legacy-batch.jsonl');
const v1Note='Recorded evidence only. An observed catalog need not be complete. Missing timing and session continuity are not inferred. Output review note counts include skipped validation as well as findings; they are not unique failures or conformance evidence. No endpoints contacted or calls replayed.';
const inputV2=(coverage,retainedToolCallRequests,reported,valid,invalid,skipped,unreported)=>({coverage,retainedToolCallRequests,reported,valid,invalid,skipped,unreported});
const allInput=(valid,invalid,skipped)=>inputV2('all-retained-requests-reported',valid+invalid+skipped,valid+invalid+skipped,valid,invalid,skipped,0);
const noCalls=inputV2('no-retained-tool-calls',0,0,null,null,null,0);
const unavailable=n=>inputV2('not-reported',n,0,null,null,null,n);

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

// A real child with a caller-owned pipe. An outer deadline prevents the test
// itself from hanging if the CLI ever regresses.
function writePipe(child,bytes){return new Promise((resolve,reject)=>child.stdin.write(bytes,error=>error?reject(error):resolve()));}
async function pipeRun(entry,args,cwd,produce,env=process.env){
  const child=spawn(process.execPath,[entry,...args],{cwd,env,stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='',expired=false;
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>stderr+=chunk);
  child.stdin.on('error',()=>{}); // expected if the consumer refuses and closes first
  const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(status,signal)=>resolve({status,signal}));});
  const timer=setTimeout(()=>{expired=true;child.kill()},12000);
  try{
    await produce(child);
    const result=await closed;assert.ok(!expired,'CLI subprocess exceeded hard test deadline');return {...result,stdout,stderr};
  }finally{clearTimeout(timer);child.stdin.destroy();if(child.exitCode===null&&child.signalCode===null)child.kill();await closed;}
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

test('explicit stdin yields the same bytes as local file in v1/v2 and every supported recording format',async()=>scratch(async dir=>{
  const marker='SYNTHETIC_STDIN_MUST_NOT_READ_DASH_FILE';
  await writeFile(join(dir,'-'),JSON.stringify([{name:marker,inputSchema:{type:'object'}}]));
  for(const [file,extra] of [[generic,[]],[historical,[]],[recording,['--format','mcporter']]]){
    const bytes=await readFile(file);
    for(const version of [[],['--summary-version','2']]){
      const expected=run([file,...extra,...version]),actual=run(['-',...extra,...version],{cwd:dir,input:bytes});
      ok(expected);ok(actual);assert.equal(actual.stdout,expected.stdout);
    }
  }
  const asFile=ok(run(['./-'],{cwd:dir}));assert.equal(asFile.scopes[0].catalog.definitions,1);
  // A file argument ignores piped bytes, and stdin is never inferred from absence of arguments.
  const expected=run([generic]),unchanged=run([generic],{input:Buffer.from(marker)});
  assert.equal(unchanged.stdout,expected.stdout);assert.equal(unchanged.status,0);
  failure(run([],{input:await readFile(generic)}),'USAGE');
  failure(run(['-','--out','-'],{input:await readFile(generic)}),'USAGE');
  failure(run(['-','--format','auto'],{input:await readFile(generic)}),'USAGE');
  assert.match(run(['--help']).stdout,/standard input \(-\)/);
}));
test('stdin reads raw bytes across chunk boundaries, and explicit regular-file redirection is equivalent',async()=>scratch(async dir=>{
  const file=join(dir,'utf8.json'),bytes=Buffer.from(JSON.stringify([{name:'fictional-é',inputSchema:{type:'object'}}]));
  await writeFile(file,bytes);const expected=run([file]);ok(expected);
  const split=bytes.indexOf(0xc3)+1;assert.ok(split>0);
  const streamed=await pipeRun(cli,['-'],dir,async child=>{
    await writePipe(child,bytes.subarray(0,split));
    await new Promise(resolve=>setTimeout(resolve,100));
    child.stdin.end(bytes.subarray(split));
  });
  ok(streamed);assert.equal(streamed.stdout,expected.stdout);assert.doesNotMatch(streamed.stdout,/fictional|é/);
  const openFile=await open(file,'r');
  try{const redirected=run(['-'],{cwd:dir,stdio:[openFile.fd,'pipe','pipe']});ok(redirected);assert.equal(redirected.stdout,expected.stdout);}
  finally{await openFile.close();}
}));
test('stdin cap, strict UTF-8, malformed recording and exclusive outputs are fixed failures',async()=>scratch(async dir=>{
  const marker='SYNTHETIC_PRIVATE_STDIN',valid=Buffer.from('{"tools":[]}'),cap=1024*1024,out=join(dir,'summary.json'),invalidOut=join(dir,'never.json');
  const exact=Buffer.concat([valid,Buffer.alloc(cap-valid.length,32)]);
  const atLimit=run(['-'],{cwd:dir,input:exact});assert.deepEqual(ok(atLimit).scopes[0].catalog,{coverage:'observed',definitions:0});
  failure(run(['-'],{cwd:dir,input:Buffer.concat([exact,Buffer.from(' ')])}),'STDIN');
  failure(run(['-'],{cwd:dir,input:Buffer.alloc(0)}),'STDIN');
  failure(run(['-'],{cwd:dir,input:Buffer.from([0x7b,0xc3,0x7d])}),'STDIN');
  failure(run(['-','--out',invalidOut],{cwd:dir,input:Buffer.from('{"'+marker+'":')}),'REVIEW',marker);
  await assert.rejects(stat(invalidOut),{code:'ENOENT'});
  const saved=run(['-','--out',out],{cwd:dir,input:valid});assert.equal(saved.status,0,saved.stderr);assert.equal(saved.stdout,'');assert.equal(saved.stderr,'');
  const original=await readFile(out,'utf8');assert.equal(original,run(['-'],{cwd:dir,input:valid}).stdout);
  failure(run(['-','--out',out],{cwd:dir,input:valid}),'OUTPUT');assert.equal(await readFile(out,'utf8'),original);
}));

test('version 1 default is byte-identical to the original golden summary and an explicit version 1 selection',()=>{
  const result=run([generic]);ok(result);
  assert.equal(result.stdout,JSON.stringify({schema:'mcpscope.capture-summary/1',format:'generic',scopes:[
    {scope:1,provenance:null,frames:3,frameStatuses:{ok:2,error:0,toolError:0,pending:1,notification:0,ambiguous:0,invalid:0,other:0},
      durations:{observed:2,unavailable:1},catalog:{coverage:'pagination-observed',definitions:2},anomalyCount:0,
      toolDefinitionViolationCount:0,heuristicFindingCount:0,outputReviewNoteCount:0}
  ],note:v1Note})+'\n');
  for(const args of [[generic],[recording,'--format','mcporter'],[historical]]){
    const original=run(args),explicit=run([...args,'--summary-version','1']);
    ok(original);ok(explicit);assert.equal(explicit.stdout,original.stdout);
    assert.ok(ok(original).scopes.every(scope=>!Object.hasOwn(scope,'inputReview')));
  }
});
test('opt-in version 2 keeps version 1 scope evidence and counts actual generic, MCPorter and batched calls separately',()=>{
  for(const [args,counts] of [
    [[generic],[allInput(2,0,0)]],[[recording,'--format','mcporter'],[allInput(1,0,0),allInput(2,0,0),noCalls]],
    [[historical],[allInput(1,1,0)]],
  ]){
    const r=run([...args,'--summary-version','2']),v2=ok(r);const v1=ok(run(args));
    assert.equal(v2.schema,'mcpscope.capture-summary/2');assert.equal(v2.format,v1.format);
    assert.deepEqual(v2.scopes.map(scope=>scope.inputReview),counts);
    assert.deepEqual(v2.scopes.map(({inputReview,...scope})=>scope),v1.scopes);
    assert.ok(v2.note.startsWith(v1.note));assert.match(v2.note,/not establish protocol success, valid output, authorization or safe execution/);
    assert.match(v2.note,/Unreported or skipped is not a match or violation/);
    for(const raw of ['read_ticket','read_note','lookup_ticket','fictional-alpha','fictional-beta','2027-01','nextCursor','structuredContent','arguments','ordinal','schema-violation','schema-unobserved',args[0]])assert.ok(!r.stdout.includes(raw),raw);
  }
});
test('actual mixed request evidence excludes notifications and separates valid inputs from RPC errors and output notes',async()=>scratch(async dir=>{
  const marker='SYNTHETIC_PRIVATE_V2',file=join(dir,marker+'.json'),name=marker+'_TOOL';
  const call=(id,args)=>({jsonrpc:'2.0',...(id===undefined?{}:{id}),method:'tools/call',params:{name,arguments:args}});
  const reply=(id,count)=>({jsonrpc:'2.0',id,result:{structuredContent:{count}}});
  const t={type:'object',properties:{count:{type:'integer'}},required:['count']};
  const capture=[
    call(1,{count:1}),reply(1,1),
    {jsonrpc:'2.0',id:2,method:'tools/list'},
    {jsonrpc:'2.0',id:2,result:{tools:[{name,inputSchema:t,outputSchema:t}]}},
    call(3,{count:2}),{jsonrpc:'2.0',id:3,error:{code:-32603,message:marker+'_ERROR'}},
    call(4,{count:marker+'_BAD'}),reply(4,1),
    call(5,{count:'sk-SYNTHETIC_PRIVATE_V2_123456'}),reply(5,1),
    call(6,{count:2}),call(7,{count:2}),reply(7,marker+'_OUTPUT'),
    call(undefined,{count:marker+'_NOTIFICATION'})
  ];
  await writeFile(file,JSON.stringify(capture));
  const r=run([file,'--summary-version','2']),s=ok(r),scope=s.scopes[0];
  assert.deepEqual(scope.inputReview,allInput(3,1,2));
  assert.equal(scope.frames,8);assert.equal(scope.frameStatuses.ok,5);assert.equal(scope.frameStatuses.error,1);
  assert.equal(scope.frameStatuses.pending,1);assert.equal(scope.frameStatuses.notification,1);
  assert.equal(scope.outputReviewNoteCount,2);
  assert.ok(!r.stdout.includes(marker));assert.ok(!r.stderr.includes(marker));
  const out=join(dir,'v2.json'),saved=run([file,'--summary-version','2','--out',out]);
  assert.equal(saved.status,0,saved.stderr);assert.equal(saved.stdout,'');assert.equal(saved.stderr,'');
  assert.equal(await readFile(out,'utf8'),r.stdout);failure(run([file,'--summary-version','2','--out',out]),'OUTPUT');
}));
test('actual recorder scopes with repeated IDs and same-named tools keep input verdicts isolated by server and direction',async()=>scratch(async dir=>{
  const file=join(dir,'mixed-recorder.ndjson'),marker='SYNTHETIC_PRIVATE_SCOPE';
  const row=(server,dir,rpc)=>({...rpc,_meta:{server,dir,ts:'2027-01-01T00:00:00.000Z'}});
  const list={jsonrpc:'2.0',method:'tools/list',id:1};
  const catalog=type=>({jsonrpc:'2.0',id:1,result:{tools:[{name:marker+'_TOOL',inputSchema:{type:'object',properties:{count:{type}},required:['count']}}]}});
  const call={jsonrpc:'2.0',id:2,method:'tools/call',params:{name:marker+'_TOOL',arguments:{count:1}}};
  const result={jsonrpc:'2.0',id:2,result:{}};
  const a=marker+'_A',b=marker+'_B';
  const rows=[row(a,'send',list),row(a,'recv',catalog('integer')),row(b,'send',list),row(b,'recv',catalog('string')),
    row(a,'send',call),row(a,'recv',result),row(b,'send',call),row(b,'recv',result),
    row(a,'recv',call),row(a,'send',result)];
  await writeFile(file,rows.map(r=>JSON.stringify(r)).join('\n'));
  const r=run([file,'--format','mcporter','--summary-version','2']),s=ok(r);
  assert.deepEqual(s.scopes.map(c=>c.provenance),[
    {server:'server-1',initiator:'send',sessionContinuity:'unknown'},
    {server:'server-2',initiator:'send',sessionContinuity:'unknown'},
    {server:'server-1',initiator:'recv',sessionContinuity:'unknown'}
  ]);
  assert.deepEqual(s.scopes.map(c=>c.inputReview),[allInput(1,0,0),allInput(0,1,0),allInput(0,0,1)]);
  assert.deepEqual(s.scopes.map(c=>c.frameStatuses.ok),[2,2,1]);assert.ok(!r.stdout.includes(marker));
}));
test('actual max retained calls can all be explicitly skipped without asserting a violation',async()=>scratch(async dir=>{
  const file=join(dir,'max.json');
  await writeFile(file,JSON.stringify(Array.from({length:1000},(_,id)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fictional'}}))));
  const s=ok(run([file,'--summary-version','2']));
  assert.equal(s.scopes[0].frames,1000);assert.equal(s.scopes[0].frameStatuses.pending,1000);
  assert.deepEqual(s.scopes[0].inputReview,allInput(0,0,1000));
}));
test('version selection is explicit and strict',()=>{
  assert.match(run(['--help']).stdout,/--summary-version 1\|2/);
  for(const args of [['--summary-version','0'],['--summary-version','02'],['--summary-version','3'],['--summary-version'],['--summary-version','2','--summary-version','1']])failure(run([generic,...args]),'USAGE');
});
test('CLI boundary keeps unavailable and partial worker evidence distinct from zero; malformed or duplicate attribution fails closed',async()=>scratch(async dir=>{
  // Deliberately substitute a small fictional historical/future worker envelope
  // in a scratch copy only, not in the package or actual-worker fixture tests.
  // Current production workers always emit one recognized row per call.
  const helper=join(dir,'tools','capture-review.mjs'),worker=join(dir,'review-worker.mjs'),file=join(dir,'fixture.json');
  await mkdir(dirname(helper));await writeFile(helper,await readFile(cli));await writeFile(file,'{}');
  const cap={frames:[{ordinal:0,method:'tools/call',status:'ok'},{ordinal:1,method:'tools/call',status:'pending'},
    {ordinal:2,method:'tools/call',status:'error'},{ordinal:3,method:'tools/call',status:'notification'},{ordinal:4,method:'tools/list',status:'ok'}],
    surfaceCoverage:'observed',tools:[],anomalies:[],inspection:{violations:[],findings:[]},resultIssues:[]};
  const recognized={ordinal:0,status:'valid',reason:'conforms',issues:[]};
  const unknown={ordinal:1,status:'valid',reason:'SYNTHETIC_PRIVATE_FUTURE_REASON'};
  const variants=[
    [undefined,unavailable(3)],[[],unavailable(3)],[null,unavailable(3)],[{},unavailable(3)],
    [[unknown],unavailable(3)],[[recognized,unknown],inputV2('partially-reported',3,1,1,0,0,2)],
    [[recognized,{...recognized,status:'invalid',reason:'schema-violation'}],unavailable(3)],
    [[recognized,{ordinal:3,status:'valid',reason:'conforms'}],unavailable(3)],
    [[recognized,{ordinal:4,status:'skipped',reason:'schema-absent'}],unavailable(3)],
    [[recognized,{ordinal:999,status:'valid',reason:'conforms'}],unavailable(3)],
    [[recognized,null],unavailable(3)], [Array(1001).fill(recognized),unavailable(3)]
  ];
  const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
  for(const [evidence,expected] of variants){
    const data={...cap,inputReviews:evidence};
    await writeFile(worker,"import {parentPort} from 'node:worker_threads'; parentPort.postMessage("+JSON.stringify({ok:true,data})+");");
    const result=node([helper,file,'--summary-version','2'],{cwd:dir,env}),s=ok(result);
    assert.deepEqual(s.scopes[0].inputReview,expected);
    assert.deepEqual(s.scopes[0].frameStatuses,{ok:2,error:1,toolError:0,pending:1,notification:1,ambiguous:0,invalid:0,other:0});
    assert.doesNotMatch(result.stdout,/SYNTHETIC_PRIVATE_FUTURE_REASON|ordinal|conforms/);
    const before=ok(node([helper,file],{cwd:dir,env}));
    assert.equal(before.schema,'mcpscope.capture-summary/1');assert.ok(!Object.hasOwn(before.scopes[0],'inputReview'));
  }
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
  const batch=ok(node([join(out,'tools/capture-review.mjs'),historical],{cwd:dir,env}));
  assert.deepEqual(batch,ok(run([historical])));assert.equal(batch.scopes[0].frames,4);assert.equal(batch.scopes[0].frameStatuses.ok,4);
  assert.deepEqual(batch.scopes[0].durations,{observed:4,unavailable:0});assert.deepEqual(batch.scopes[0].catalog,{coverage:'observed',definitions:1});
  assert.equal(batch.scopes[0].outputReviewNoteCount,1);assert.doesNotMatch(JSON.stringify(batch),/read_note|structuredContent/);
  for(const args of [[generic],[recording,'--format','mcporter'],[historical]]){
    const result=node([join(out,'tools/capture-review.mjs'),...args,'--summary-version','2'],{cwd:dir,env});
    ok(result);assert.equal(result.stdout,run([...args,'--summary-version','2']).stdout);
  }
  // Exercise the prebuilt CLI from a different cwd and with the server absent.
  const entry=join(out,'tools/capture-review.mjs'),fixture=await readFile(join(out,'examples/legacy-batch.jsonl'));
  const pipe=node([entry,'-','--summary-version','2'],{cwd:dir,env,input:fixture});ok(pipe);
  assert.equal(pipe.stdout,run([historical,'--summary-version','2']).stdout);
  const valid=Buffer.from('{"tools":[]}'),exact=Buffer.concat([valid,Buffer.alloc(1024*1024-valid.length,32)]);
  assert.equal(ok(node([entry,'-'],{cwd:dir,env,input:exact})).scopes[0].catalog.definitions,0);
  failure(node([entry,'-'],{cwd:dir,env,input:Buffer.concat([exact,Buffer.from(' ')])}),'STDIN');
  failure(node([entry,'-'],{cwd:dir,env,input:Buffer.from([0xff])}),'STDIN');
  const notWritten=join(dir,'stdin-timeout.json'),marker='SYNTHETIC_PRIVATE_STDIN_TIMEOUT';
  let drip,elapsed;const start=Date.now();
  try{
    const hung=await pipeRun(entry,['-','--out',notWritten],dir,async child=>{
      // Even the complete JSON content cannot be reviewed until EOF. Small
      // periodic chunks must not extend the total input deadline.
      await writePipe(child,Buffer.from(JSON.stringify([{name:marker,inputSchema:{type:'object'}}])));
      drip=setInterval(()=>{if(child.stdin.writable)child.stdin.write(' ')},200);
    },env);
    elapsed=Date.now()-start;failure(hung,'STDIN',marker);
    assert.ok(elapsed>=4500&&elapsed<11000,'held stdin must stop on its fixed total deadline');
    await assert.rejects(stat(notWritten),{code:'ENOENT'});
  }finally{clearInterval(drip);}
  // File input does not wait for an inherited open pipe.
  const fileOnly=await pipeRun(entry,[join(out,'examples/capture.json')],dir,async()=>{},env);ok(fileOnly);
  assert.equal(fileOnly.stdout,run([generic]).stdout);
  await rename(join(out,'review-worker.mjs'),join(out,'review-worker.disabled'));
  failure(node([join(out,'tools/capture-review.mjs'),generic],{cwd:dir,env}),'WORKER');
}));
