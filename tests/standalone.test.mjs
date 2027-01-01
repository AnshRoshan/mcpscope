import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,stat,rm,realpath} from 'node:fs/promises';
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
  const review=await send('/api/config-review',{mcpServers:{fixture:{tools:[{name:'read_email'},{name:'send_message'}]}}});assert.equal(review.status,200);assert.ok((await review.json()).findings.some(f=>f.ruleId==='injection-write'));
  const cap=await send('/api/capture',{name:'fictional',text:JSON.stringify([{name:'lookup',inputSchema:{type:'object'}}])});assert.equal(cap.status,200);assert.equal((await cap.json()).tools[0].name,'lookup');
  const refused=spawnSync(process.execPath,['scripts/package-standalone.mjs','--out',out],{encoding:'utf8'});assert.notEqual(refused.status,0,'existing output targets must not be overwritten');
 }finally{
  if(app){app.closeAllConnections();await new Promise(r=>app.close(r));}
  // Remove only our own uniquely-created disposable test directory.
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-package-'));await rm(target,{recursive:true,force:true});
 }
});
