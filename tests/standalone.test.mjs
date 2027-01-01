import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,stat,rm,realpath,rename,symlink,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
test('packaged Node-only folder runs real local UI, config and capture without node_modules',{timeout:30000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-package-'));const out=join(tmp,'app');let app;
 try{
  const packaged=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.equal(packaged.status,0,packaged.stderr);
  await assert.rejects(stat(join(out,'node_modules')),{code:'ENOENT'});
  const hashes=JSON.parse(await readFile(join(out,'FILES.sha256.json'),'utf8'));
  for(const [file,sha] of Object.entries(hashes))assert.equal(createHash('sha256').update(await readFile(join(out,file))).digest('hex'),sha);
  const notices=JSON.parse(await readFile(join(out,'THIRD-PARTY-NOTICES.json'),'utf8'));assert.ok(notices.some(n=>n.name==='ajv')&&notices.some(n=>n.name==='react-dom'));
  const {start}=await import(pathToFileURL(join(out,'server.mjs')).href);app=await start(0);const base='http://127.0.0.1:'+app.address().port;
  const send=(path,body)=>fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)});
  for(const route of ['/','/app.js','/app.css'])assert.equal((await fetch(base+route)).status,200);
  const review=await send('/api/config-review',{mcpServers:{fixture:{tools:[{name:'read_email'},{name:'send_message'}]}}});assert.equal(review.status,200);const report=await review.json();assert.ok(report.findings.some(f=>f.ruleId==='injection-write'));
  const baseline=await send('/api/config-baseline',{...report,unretained:'SYNTHETIC_NOT_FOR_PROJECTION'});assert.equal(baseline.status,200);
  assert.deepEqual(await baseline.json(),{schemaVersion:report.schemaVersion,rulesVersion:report.rulesVersion,score:report.score,fingerprints:report.findings.map(f=>f.fingerprint),truncated:report.coverage.truncated});
  const cap=await send('/api/capture',{name:'fictional',text:JSON.stringify([{name:'lookup',inputSchema:{type:'object'}}])});assert.equal(cap.status,200);assert.equal((await cap.json()).tools[0].name,'lookup');
  const refused=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.notEqual(refused.status,0,'existing output targets must not be overwritten');
 }finally{
  if(app){app.closeAllConnections();await new Promise(r=>app.close(r));}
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
  const diff=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'diff',artifact,artifact],{cwd:tmp,encoding:'utf8'});
  assert.equal(diff.status,0,diff.stderr);assert.equal(JSON.parse(diff.stdout).scoreDelta,0);
  const rendered=join(tmp,'review.html');
  const html=spawnSync(process.execPath,[join(out,'tools','blastmap.mjs'),'report',artifact,rendered],{cwd:tmp,encoding:'utf8'});
  assert.equal(html.status,0,html.stderr);assert.match(await readFile(rendered,'utf8'),/Passive MCP configuration review/);
 }finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-package-'));await rm(target,{recursive:true,force:true});
 }
});
