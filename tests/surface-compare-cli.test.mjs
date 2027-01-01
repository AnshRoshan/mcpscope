import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdtemp,stat,rename,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename,dirname,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url)),cli=join(root,'tools/surface-compare.mjs');
const examples=join(root,'docs/examples/saved-surfaces');
const observed=join(examples,'observed.json'),empty=join(examples,'paged-empty.json'),absent=join(examples,'absent.json');
const node=(args,opts={})=>spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:20000,...opts});
const run=(args,opts)=>node([cli,...args],opts);
function ok(r){assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return JSON.parse(r.stdout)}
function fail(r,code,markers=[]){assert.equal(r.error,undefined);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.deepEqual(Object.keys(JSON.parse(r.stderr)),['error','message']);assert.equal(JSON.parse(r.stderr).error,code);for(const marker of markers)assert.ok(!r.stderr.includes(marker));}
async function scratch(fn){
 const dir=await mkdtemp(join(tmpdir(),'mcpscope-surface-cli-'));
 try{await fn(dir)}finally{
  const target=await realpath(dir),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-surface-cli-'));
  await rm(target,{recursive:true,force:true});
 }
}
const obs=(before=0,after=0,fields=0,indeterminate=0)=>({notObservedBeforeUnconfirmed:before,notObservedAfterUnconfirmed:after,sharedNameFieldDifferenceNotes:fields,indeterminateNotes:indeterminate});
const tool=name=>({name,inputSchema:{type:'object'}});
function supplied(tools,name='SYNTHETIC_PRIVATE_CAPTURE'){
 return {format:'mcpscope/capture-1',partial:false,frameCoverage:'all-retained',
  capture:{name,createdAt:'2027-01-01T00:00:00.000Z',frameCount:0,tools,anomalies:[],surfaceObserved:true,surfaceCoverage:'observed',
   provenance:{format:'mcporter',server:'server-777',initiator:'send',sessionContinuity:'unknown',lifecycleCount:3}},
  frames:[],inspection:{findings:[{detail:'SYNTHETIC_PRIVATE_FOREIGN_PAYLOAD'}]},inputReviews:[{message:'SYNTHETIC_PRIVATE_FOREIGN_PAYLOAD'}]};
}
test('genuine saved surface fixtures yield unconfirmed not-observed counts in either direction',()=>{
 const r=run([observed,empty]),result=ok(r);assert.equal(result.schema,'mcpscope.saved-surface-comparison/1');
 assert.deepEqual(result.evidence,{origin:'independent-supplied-artifacts',authenticated:false,sameServerEstablished:false,sessionContinuity:'unknown'});
 assert.deepEqual(result.before,{surfaceCoverage:'observed',definitionCount:1,frameCoverage:'all-retained',frameCount:1,retainedFrameCount:1,recordingFormat:'unspecified'});
 assert.deepEqual(result.after,{...result.before,surfaceCoverage:'pagination-observed',definitionCount:0});
 assert.deepEqual(result.observations,obs(0,1));
 assert.deepEqual(ok(run([empty,observed])).observations,obs(1,0));
 const same=ok(run([observed,observed]));assert.deepEqual(same.observations,obs());assert.match(same.note,/Zero notes do not establish equivalence/);
 for(const leaked of ['read_note','FICTIONAL_CURSOR','Fictional catalog','2027-01-01','tools/list',observed,empty])assert.ok(!r.stdout.includes(leaked));
});
test('shared comparator does not pair masked identity markers or treat duplicate/field differences as definite drift',async()=>scratch(async dir=>{
 const left=join(dir,'before.json'),right=join(dir,'after.json');
 const common='SYNTHETIC_COMMON_NAME',duplicate='SYNTHETIC_DUPLICATE',removed='SYNTHETIC_REMOVED',added='SYNTHETIC_ADDED',maskedField='SYNTHETIC_MASKED_FIELD',mask='[REDACTED KEY 2]';
 const typed=(name,type)=>({name,inputSchema:{type:'object',properties:{SYNTHETIC_FIELD:{type}}}});
 await writeFile(left,JSON.stringify(supplied([typed(common,'number'),tool(removed),tool(duplicate),tool(duplicate),typed(mask,'number'),{...tool(maskedField),description:'[REDACTED]'}])));
 await writeFile(right,JSON.stringify(supplied([typed(common,'string'),tool(added),tool(duplicate),typed(mask,'string'),{...tool(maskedField),description:'[REDACTED]'}])));
 const r=run([left,right]),result=ok(r);
 assert.deepEqual(result.observations,obs(1,1,1,3),'masked tool identity, duplicate identity, and masked description each indeterminate');
 assert.equal(result.before.definitionCount,6);assert.equal(result.after.definitionCount,5);
 assert.equal(result.before.recordingFormat,'mcporter');assert.equal(result.after.recordingFormat,'mcporter');
 assert.equal(result.evidence.sameServerEstablished,false,'same opaque alias cannot prove cross-file identity');
 assert.equal(result.evidence.authenticated,false);assert.match(result.note,/not confirmed additions\/removals/);
 for(const marker of ['server-777',common,duplicate,removed,added,maskedField,mask,'SYNTHETIC_FIELD','SYNTHETIC_PRIVATE_CAPTURE','SYNTHETIC_PRIVATE_FOREIGN_PAYLOAD'])assert.ok(!r.stdout.includes(marker)&&!r.stderr.includes(marker));
}));
test('valid partial retained frame evidence does not imply complete catalog or restored traffic',async()=>scratch(async dir=>{
 const file=join(dir,'partial.json'),data=JSON.parse(await readFile(observed,'utf8'));
 data.partial=true;data.frameCoverage='partial-retained';data.frames=[];
 data.capture.surfaceCoverage='unknown';data.metrics=[{tool:'SYNTHETIC_PRIVATE_METRIC'}];await writeFile(file,JSON.stringify(data));
 const r=run([observed,file]),result=ok(r);assert.deepEqual(result.observations,obs());
 assert.equal(result.after.surfaceCoverage,'unknown');assert.equal(result.after.frameCoverage,'partial-retained');
 assert.equal(result.after.frameCount,1);assert.equal(result.after.retainedFrameCount,0);
 assert.doesNotMatch(r.stdout,/SYNTHETIC_PRIVATE_METRIC|read_note/);
}));
test('strict projection rejects absent catalog, inconsistent and oversized evidence without emitting a partial summary',async()=>scratch(async dir=>{
 const marker='SYNTHETIC_PRIVATE_PATH_AND_CONTENT',file=join(dir,marker+'.json');
 for(const pair of [[absent,observed],[observed,absent]])fail(run(pair),'REVIEW');
 const wrong=supplied([tool(marker)],marker);wrong.partial=true;
 await writeFile(file,JSON.stringify(wrong));fail(run([observed,file]),'REVIEW',[marker]);
 const tooMany=supplied(Array.from({length:1001},()=>tool(marker)),marker);await writeFile(file,JSON.stringify(tooMany));fail(run([file,empty]),'REVIEW',[marker]);
 let deep=tool(marker);for(let i=0;i<35;i++)deep={x:deep};await writeFile(file,JSON.stringify(supplied([{...tool(marker),inputSchema:deep}])));fail(run([empty,file]),'REVIEW',[marker]);
 await writeFile(file,'{"not valid '+marker);fail(run([file,observed]),'REVIEW',[marker]);
 await writeFile(file,Buffer.from([0xff,0x7b]));fail(run([observed,file]),'INPUT',[marker]);
 const valid=Buffer.from(JSON.stringify(supplied([])));await writeFile(file,Buffer.concat([valid,Buffer.alloc(1024*1024-valid.length,32)]));assert.equal(ok(run([file,empty])).before.definitionCount,0);
 await writeFile(file,Buffer.concat([valid,Buffer.alloc(1024*1024+1-valid.length,32)]));fail(run([empty,file]),'INPUT',[marker]);
 fail(run([dir,observed]),'INPUT');fail(run(['https://example.invalid/'+marker,observed]),'USAGE',[marker]);
 fail(run([observed,empty,'--unknown','out.json']),'USAGE');
}));
test('summary output exclusively creates a new file and failures never overwrite source artifacts',async()=>scratch(async dir=>{
 const file=join(dir,'summary.json'),before=join(dir,'before.json'),original=await readFile(observed);await writeFile(before,original);
 const stdout=run([before,empty]);ok(stdout);
 const written=run([before,empty,'--out',file]);assert.equal(written.status,0,written.stderr);assert.equal(written.stdout,'');assert.equal(written.stderr,'');assert.equal(await readFile(file,'utf8'),stdout.stdout);
 fail(run([before,empty,'--out',file]),'OUTPUT');fail(run([before,empty,'--out',before]),'OUTPUT');
 assert.deepEqual(await readFile(before),original);assert.equal(await readFile(file,'utf8'),stdout.stdout);
 const untouched=join(dir,'untouched.json');fail(run([before,absent,'--out',untouched]),'REVIEW');await assert.rejects(stat(untouched),{code:'ENOENT'});
}));
test('integrity-verified portable package runs comparison using the actual bundled worker without a server or dependencies',async()=>scratch(async dir=>{
 const out=join(dir,'app'),made=node(['scripts/package-standalone.mjs','--out',out]);assert.equal(made.status,0,made.stderr);
 const checked=node([join(out,'verify-package.mjs')],{cwd:dir});assert.equal(checked.status,0,checked.stderr);
 const manifest=JSON.parse(await readFile(join(out,'FILES.sha256.json'),'utf8'));assert.ok(manifest['tools/surface-compare.mjs']);
 assert.match(await readFile(join(out,'START-HERE.md'),'utf8'),/tools\/surface-compare\.mjs/);
 await assert.rejects(stat(join(out,'node_modules')),{code:'ENOENT'});await assert.rejects(stat(join(out,'src/lib/saved-surface-comparison.ts')),{code:'ENOENT'});
 await rename(join(out,'server.mjs'),join(out,'server.disabled'));
 const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})},entry=join(out,'tools/surface-compare.mjs');
 const result=node([entry,observed,empty],{cwd:dir,env});assert.deepEqual(ok(result),ok(run([observed,empty])));
 fail(node([entry,observed,absent],{cwd:dir,env}),'REVIEW');
 await rename(join(out,'review-worker.mjs'),join(out,'review-worker.disabled'));fail(node([entry,observed,empty],{cwd:dir,env}),'WORKER');
}));
