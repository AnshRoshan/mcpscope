import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,stat,realpath} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,basename,dirname,isAbsolute,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
const node=(args,cwd)=>spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',timeout:20000});
const fixtures=[
 'config.json','config-reduced.json','capture.json','editor-portability.json','mcporter.ndjson','legacy-batch.jsonl','codex-mcp.toml',
 'incident-inventory/configuration.json','incident-inventory/recorded-incident.ndjson','saved-surfaces/observed.json','saved-surfaces/paged-empty.json'
].map(name=>'examples/'+name);
const commands=[
 'node tools/blastmap.mjs scan examples/config.json --summary-json',
 'node tools/blastmap.mjs portability examples/editor-portability.json',
 'node tools/capture-review.mjs examples/capture.json',
 'node tools/blastmap.mjs scan examples/incident-inventory/configuration.json --summary-json',
 'node tools/capture-review.mjs examples/incident-inventory/recorded-incident.ndjson',
 'node tools/capture-review.mjs examples/mcporter.ndjson --format mcporter',
 'node tools/capture-review.mjs examples/legacy-batch.jsonl',
 'node tools/capture-review.mjs examples/legacy-batch.jsonl --summary-version 2',
 'node tools/blastmap.mjs codex-config examples/codex-mcp.toml',
 'node tools/surface-compare.mjs examples/saved-surfaces/observed.json examples/saved-surfaces/paged-empty.json',
 'node tools/blastmap.mjs scan examples/config.json --artifact example-before.json',
 'node tools/blastmap.mjs scan examples/config-reduced.json --artifact example-after.json',
 'node tools/blastmap.mjs diff-report example-before.json example-after.json example-comparison.html'
];
function succeeded(result){assert.equal(result.error,undefined);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');return result.stdout;}
async function close(server){await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
async function scratch(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-example-'));
 try{await fn(tmp)}finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-example-'));
  await rm(target,{recursive:true,force:true});
 }
}

test('documented offline examples run with only the verified portable files, Node and a new output directory',{timeout:50000},async()=>scratch(async tmp=>{
 // The hosted preview workflow supplies its actual freshly re-extracted ZIP;
 // ordinary source verification packages a separate disposable directory.
 // No caller-supplied package files are changed by this test.
 const extracted=process.env.MCPSCOPE_TEST_EXTRACTED_PACKAGE;
 const out=extracted?await realpath(resolve(extracted)):join(tmp,'portable workbench');
 if(!extracted)succeeded(node(['scripts/package-standalone.mjs','--out',out],root));
 const verify=()=>node(['verify-package.mjs'],out);
 const check=succeeded(verify());assert.match(check,/not a signature or proof of authenticity/);
 const manifest=JSON.parse(await readFile(join(out,'FILES.sha256.json'),'utf8'));
 assert.deepEqual(Object.keys(manifest).filter(path=>path.startsWith('examples/')).sort(),[...fixtures].sort());
 let bytes=0;
 for(const path of fixtures){
  const data=await readFile(join(out,path));bytes+=data.length;
  assert.ok(data.length>0&&data.length<=8192);
  assert.equal(createHash('sha256').update(data).digest('hex'),manifest[path]);
  // Confirm the fixed allowlist is byte-identical to the reviewed tracked fixtures.
  assert.deepEqual(data,await readFile(join(root,'docs',path)));
 }
 assert.ok(bytes<=24*1024);
 for(const path of ['node_modules','package.json','docs','examples/portability-matrix.json','examples/saved-surfaces/absent.json'])await assert.rejects(stat(join(out,path)),{code:'ENOENT'});
 const starter=await readFile(join(out,'START-HERE.md'),'utf8');
 const documented=starter.split(/\r?\n/).filter(line=>line.startsWith('node tools/'));
 assert.deepEqual(documented,commands,'every offline command must be reproducible');
 // Readiness probes a fresh local port but leaves no listener.
 const probe=createServer();
 await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve)});
 const port=probe.address().port;await close(probe);
 assert.match(succeeded(node(['launch.mjs','--check','--port',String(port)],out)),/Readiness only/);
 const rebound=createServer();await new Promise((resolve,reject)=>{rebound.once('error',reject);rebound.listen(port,'127.0.0.1',resolve)});await close(rebound);
 // This process does not start the server, install anything or use a shell.
 // Outputs are redirected only to fresh paths in the test's own scratch folder,
 // preserving the original command's ordering and bundled relative inputs.
 const outputs=new Map(['example-before.json','example-after.json','example-comparison.html'].map(name=>[name,join(tmp,name)]));
 const lines=documented.map(line=>line.split(' ').slice(1).map(arg=>outputs.get(arg)??arg));
 const results=lines.map(args=>succeeded(node(args,out)));
 const [staticReview,portability,generic,inventoryConfig,inventory,scoped,historical,historicalV2,codex,surfaces]=results.slice(0,10).map(JSON.parse);
 assert.equal(staticReview.score,15);assert.equal(staticReview.severityCounts.high,1);
 assert.equal(portability.serverCount,2);assert.equal(portability.observations.length,8);assert.equal(portability.status,'review-needed');
 assert.equal(generic.scopes[0].frames,3);assert.equal(generic.scopes[0].frameStatuses.pending,1);assert.equal(generic.scopes[0].catalog.coverage,'pagination-observed');
 assert.equal(inventoryConfig.score,22);assert.equal(inventoryConfig.findingCount,2);
 assert.equal(inventory.scopes[0].frames,11);assert.equal(inventory.scopes[0].frameStatuses.notification,1);assert.equal(inventory.scopes[0].frameStatuses.error,1);assert.equal(inventory.scopes[0].frameStatuses.toolError,1);assert.equal(inventory.scopes[0].frameStatuses.pending,1);
 assert.deepEqual(scoped.scopes.map(scope=>scope.frames),[2,3,1]);assert.ok(scoped.scopes.every(scope=>scope.provenance.sessionContinuity==='unknown'));
 assert.equal(historical.scopes[0].frames,4);assert.equal(historical.scopes[0].frameStatuses.ok,4);
 assert.equal(historical.schema,'mcpscope.capture-summary/1');assert.equal(historicalV2.schema,'mcpscope.capture-summary/2');
 const {inputReview,...retained}=historicalV2.scopes[0];
 assert.deepEqual(retained,historical.scopes[0]);
 assert.deepEqual(inputReview,{coverage:'all-retained-requests-reported',retainedToolCallRequests:2,reported:2,valid:1,invalid:1,skipped:0,unreported:0});
 assert.equal(codex.serverCount,3);assert.deepEqual(codex.transport,{stdio:2,http:1});assert.ok(!Object.hasOwn(codex,'score'));
 assert.equal(surfaces.observations.notObservedAfterUnconfirmed,1);assert.equal(surfaces.after.surfaceCoverage,'pagination-observed');assert.equal(surfaces.evidence.sameServerEstablished,false);
 for(const result of results.slice(0,10))assert.doesNotMatch(result,/FICTIONAL_PRIVATE|FICTIONAL_REDACTION|fictional-alpha|fictional-beta|read_ticket|lookup_ticket|DEMO-42|example\.invalid|read_note/);
 const before=JSON.parse(await readFile(outputs.get('example-before.json'),'utf8')),after=JSON.parse(await readFile(outputs.get('example-after.json'),'utf8'));
 assert.equal(before.score,15);assert.equal(after.score,0);assert.equal(before.rulesVersion,after.rulesVersion);
 const html=await readFile(outputs.get('example-comparison.html'),'utf8');assert.match(html,/Only-before does not establish remediation/);
 const refusal=node(lines.at(-1),out);assert.equal(refusal.status,1);assert.equal(refusal.stdout,'');assert.match(refusal.stderr,/SCAN_ERROR/);assert.equal(await readFile(outputs.get('example-comparison.html'),'utf8'),html);
 // All inputs, bundled code, manifest and notices remain unchanged.
 succeeded(verify());
}));

test('an omitted fictional example is required by the integrity verifier',{timeout:30000},async()=>scratch(async tmp=>{
 const out=join(tmp,'missing-example');
 succeeded(node(['scripts/package-standalone.mjs','--out',out],root));
 const name='examples/config.json',manifestPath=join(out,'FILES.sha256.json');
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));delete manifest[name];
 await writeFile(manifestPath,JSON.stringify(manifest));await rm(join(out,name));
 const verified=node(['verify-package.mjs'],out);
 assert.equal(verified.status,1);assert.match(verified.stderr,/omits a required package file/);
}));
