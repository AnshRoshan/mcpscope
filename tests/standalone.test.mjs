import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,stat,rm,realpath,rename,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {createServer} from 'node:net';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
// The portable quickstart is a real Node process, not an imported server or
// node --eval (which can pass incompatible flags to its review worker).
async function unusedLoopbackPort(){
 const probe=createServer();
 await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
 const port=probe.address().port;
 await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()));
 return port;
}
function waitUntilReady(child,base){
 return new Promise((resolve,reject)=>{
  let stdout='',stderr='';
  const finish=(error)=>{
   clearTimeout(timer);child.stdout.off('data',out);child.stderr.off('data',err);child.off('error',failed);child.off('exit',exited);
   error?reject(error):resolve();
  };
  const out=chunk=>{stdout+=chunk;if(stdout.includes('MCPscope local workbench: '+base))finish();};
  const err=chunk=>{stderr+=chunk;};
  const failed=error=>finish(error);
  const exited=code=>finish(Error('Portable server exited ('+code+'): '+stderr));
  const timer=setTimeout(()=>finish(Error('Portable server did not report its own loopback listener. '+stderr)),10000);
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',out);child.stderr.on('data',err);child.once('error',failed);child.once('exit',exited);
 });
}

test('packaged Node-only process serves UI, config, saved baseline and scoped capture without node_modules',{timeout:40000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-package-'));const out=join(tmp,'app');let app,closed;
 try{
  const packaged=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.equal(packaged.status,0,packaged.stderr);
  await assert.rejects(stat(join(out,'node_modules')),{code:'ENOENT'});
  const hashes=JSON.parse(await readFile(join(out,'FILES.sha256.json'),'utf8'));
  for(const [file,sha] of Object.entries(hashes))assert.equal(createHash('sha256').update(await readFile(join(out,file))).digest('hex'),sha);
  const notices=JSON.parse(await readFile(join(out,'THIRD-PARTY-NOTICES.json'),'utf8'));assert.ok(notices.some(n=>n.name==='ajv')&&notices.some(n=>n.name==='react-dom'));
  const port=await unusedLoopbackPort(),base='http://127.0.0.1:'+port;
  // If the selected port is taken before startup, the child exits and the test
  // fails; never fetch from a listener without our child's readiness message.
  const env={PORT:String(port)};
  if(process.platform==='win32'&&process.env.SystemRoot)env.SystemRoot=process.env.SystemRoot;
  app=spawn(process.execPath,['server.mjs'],{cwd:out,env,stdio:['ignore','pipe','pipe']});
  closed=new Promise(resolve=>app.once('close',resolve));
  await waitUntilReady(app,base);
  const send=(path,body)=>fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  for(const route of ['/','/app.js','/app.css','/api/health'])assert.equal((await fetch(base+route,{signal:AbortSignal.timeout(10000)})).status,200);
  const review=await send('/api/config-review',{mcpServers:{fixture:{tools:[{name:'read_email'},{name:'send_message'}]}}});assert.equal(review.status,200);const report=await review.json();assert.ok(report.findings.some(f=>f.ruleId==='injection-write'));
  const baseline=await send('/api/config-baseline',{...report,unretained:'SYNTHETIC_NOT_FOR_PROJECTION'});assert.equal(baseline.status,200);
  assert.deepEqual(await baseline.json(),{schemaVersion:report.schemaVersion,rulesVersion:report.rulesVersion,score:report.score,fingerprints:report.findings.map(f=>f.fingerprint),truncated:report.coverage.truncated});
  const cap=await send('/api/capture',{name:'fictional',text:JSON.stringify([{name:'lookup',inputSchema:{type:'object'}}])});assert.equal(cap.status,200);assert.equal((await cap.json()).tools[0].name,'lookup');
  // The shipped worker must retain explicit recording scope isolation, not
  // just serve generic captures. Use the documented fictional recording.
  const text=await readFile('docs/examples/mcporter.ndjson','utf8');
  const recording=await send('/api/capture',{name:'Fictional portable recording',format:'mcporter',text});assert.equal(recording.status,200);
  const observed=await recording.json();assert.equal(observed.kind,'mcporter-scopes');assert.equal(observed.captures.length,3);
  const byScope=(server,initiator)=>observed.captures.find(c=>c.provenance.server===server&&c.provenance.initiator===initiator);
  const alpha=byScope('server-1','send'),beta=byScope('server-2','send'),reverse=byScope('server-1','recv');
  assert.deepEqual(alpha.frames.map(f=>f.durationMs),[20,40]);assert.deepEqual(beta.frames.map(f=>f.durationMs),[9,70,25]);
  assert.deepEqual(reverse.frames.map(f=>f.durationMs),[10]);assert.equal(reverse.surfaceCoverage,'unknown');
  assert.ok(observed.captures.every(c=>c.provenance.sessionContinuity==='unknown'));
  assert.doesNotMatch(JSON.stringify(observed),/fictional-alpha|fictional-beta|_meta|\$transport\/(?:start|close)/);
  const refused=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.notEqual(refused.status,0,'existing output targets must not be overwritten');
 }finally{
  if(app){if(app.exitCode===null&&app.signalCode===null)app.kill();await closed;}
  // Remove only our own uniquely-created disposable test directory.
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-package-'));await rm(target,{recursive:true,force:true});
 }
});

test('portable integrity command detects corrupt, missing, extra and unsafe manifest entries',{timeout:30000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-package-'));const out=join(tmp,'app');
 const verify=()=>spawnSync(process.execPath,[join(out,'verify-package.mjs')],{cwd:tmp,encoding:'utf8'});
 try{
  const packaged=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.equal(packaged.status,0,packaged.stderr);
  const good=verify();assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/not a signature or proof of authenticity/i);
  const starter=await readFile(join(out,'START-HERE.md'),'utf8');assert.match(starter,/node verify-package\.mjs/);
  const main=join(out,'dist','main.js'),original=await readFile(main);
  await writeFile(main,Buffer.concat([original,Buffer.from('corrupt')]));
  const changed=verify();assert.equal(changed.status,1);assert.match(changed.stderr,/SHA-256 mismatch/);
  await writeFile(main,original);
  const license=join(out,'LICENSE'),licenseBytes=await readFile(license);
  await rm(license);const missing=verify();assert.equal(missing.status,1);assert.match(missing.stderr,/missing/i);
  await writeFile(license,licenseBytes);
  const extra=join(out,'extra.txt');await writeFile(extra,'fictional unexpected file');assert.match(verify().stderr,/Unexpected files/);await rm(extra);
  const manifest=join(out,'FILES.sha256.json'),bytes=await readFile(manifest),hashes=JSON.parse(bytes);
  assert.ok(Object.hasOwn(hashes,'verify-package.mjs'),'verifier must itself be listed in manifest');
  assert.ok(Object.hasOwn(hashes,'tools/artifact.mjs'),'shared artifact validator must be shipped and listed');
  await writeFile(manifest,JSON.stringify({...hashes,'../outside.txt':'0'.repeat(64)}));
  const traversal=verify();assert.equal(traversal.status,1);assert.match(traversal.stderr,/Invalid package manifest entry/);
  await writeFile(manifest,JSON.stringify({...hashes,'SERVER.MJS':'0'.repeat(64)}));assert.match(verify().stderr,/Invalid package manifest entry/);
  const omitted={...hashes};delete omitted['server.mjs'];await writeFile(manifest,JSON.stringify(omitted));assert.match(verify().stderr,/omits a required package file/);
  const omittedArtifact={...hashes};delete omittedArtifact['tools/artifact.mjs'];await writeFile(manifest,JSON.stringify(omittedArtifact));assert.match(verify().stderr,/omits a required package file/);
  await writeFile(manifest,bytes);assert.equal(verify().status,0);
  // A listed directory replaced by a junction/symlink is rejected even when it points to matching bytes.
  const dist=join(out,'dist'),saved=join(tmp,'saved-dist');await rename(dist,saved);
  await symlink(saved,dist,process.platform==='win32'?'junction':'dir');
  const linked=verify();assert.equal(linked.status,1);assert.match(linked.stderr,/Linked package entry/);
  await unlink(dist);await rename(saved,dist);assert.equal(verify().status,0);
  // The portable CLI is runnable from an unrelated cwd without node_modules.
  const fixture=join(tmp,'fixture.json'),artifact=join(tmp,'review.json');
  await writeFile(fixture,JSON.stringify({mcpServers:{fixture:{tools:[{name:'read_email'}]}}}));
  const cli=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'scan',fixture,'--artifact',artifact],{cwd:tmp,encoding:'utf8'});
  assert.equal(cli.status,0,cli.stderr);assert.ok(Number.isInteger(JSON.parse(await readFile(artifact,'utf8')).score));
  const summary=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'scan',fixture,'--summary-json'],{cwd:tmp,encoding:'utf8'});
  assert.equal(summary.status,0,summary.stderr);assert.equal(JSON.parse(summary.stdout).gate.outcome,'not-requested');assert.ok(!summary.stdout.includes('read_email'));
  const portability=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'portability',fixture],{cwd:tmp,encoding:'utf8'});
  assert.equal(portability.status,0,portability.stderr);const preflight=JSON.parse(portability.stdout);assert.equal(preflight.serverCount,1);assert.ok(preflight.observations.some(item=>item.code==='toolsShape'));assert.ok(!portability.stdout.includes('read_email'));
  const diff=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'diff',artifact,artifact],{cwd:tmp,encoding:'utf8'});
  assert.equal(diff.status,0,diff.stderr);assert.equal(JSON.parse(diff.stdout).scoreDelta,0);
  const rendered=join(tmp,'review.html');
  const html=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'report',artifact,rendered],{cwd:tmp,encoding:'utf8'});
  assert.equal(html.status,0,html.stderr);assert.match(await readFile(rendered,'utf8'),/Passive MCP configuration review/);
 }finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-package-'));await rm(target,{recursive:true,force:true});
 }
});
