import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,stat,realpath} from 'node:fs/promises';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const listen=async server=>{
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return server.address().port;
};
const close=server=>new Promise(resolve=>server.close(resolve));
const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
const run=(args,cwd=root)=>spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:20000,env});
const fixture=name=>readFile(join(root,'docs/examples/saved-surfaces',name+'.json'));
async function ownedStartup(app){
 // Reserve an ephemeral candidate port, then release before real CLI startup.
 // Only send requests after this child announces the exact readiness line.
 for(let attempt=0;attempt<3;attempt++){
  const reservation=createServer(),port=await listen(reservation);await close(reservation);
  const base='http://127.0.0.1:'+port;
  const child=spawn(process.execPath,[join(app,'server.mjs')],{cwd:app,env:{...env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  const ended=new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve);});
  let output='',timer;
  child.stderr.resume();
  const ready=new Promise(resolve=>{
   child.stdout.on('data',chunk=>{
    output=(output+chunk.toString('utf8')).slice(-4096);
    if(output.includes('MCPscope local workbench: '+base+'\n')||output.includes('MCPscope local workbench: '+base+'\r\n'))resolve(true);
   });
   timer=setTimeout(()=>resolve(false),5000);
  });
  const success=await Promise.race([ready,ended.then(()=>false)]);
  clearTimeout(timer);
  if(success)return {base,child,ended};
  child.kill();await ended;
 }
 assert.fail('Packaged Node-only server failed to announce loopback readiness');
}

test('actual portable Node startup supports saved-surface projection and HTTP declaration counts without contacting a configured endpoint',{timeout:60000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-saved-portable-')),out=join(tmp,'app');
 let running,sentinel,connections=0;
 try{
  const packaged=run(['scripts/package-standalone.mjs','--out',out]);
  assert.equal(packaged.status,0,packaged.stderr);
  const integrity=run([join(out,'verify-package.mjs')],tmp);assert.equal(integrity.status,0,integrity.stderr);
  await assert.rejects(stat(join(out,'node_modules')),{code:'ENOENT'});
  await assert.rejects(stat(join(out,'src/lib/saved-surface.ts')),{code:'ENOENT'});
  running=await ownedStartup(out);
  const send=(path,body,origin=running.base)=>fetch(running.base+path,{
   method:'POST',headers:{origin,'content-type':'application/json'},body:Buffer.isBuffer(body)?body:JSON.stringify(body),
   signal:AbortSignal.timeout(8000)
  });
  for(const name of ['observed','paged-empty']){
   const bytes=await fixture(name),artifact=JSON.parse(bytes);
   const response=await send('/api/saved-surface',bytes);assert.equal(response.status,200);
   const projected=await response.json();
   assert.deepEqual(projected,{kind:'saved-capture-surface',origin:'supplied-artifact',name:artifact.capture.name,createdAt:artifact.capture.createdAt,
    surface:artifact.capture.tools,surfaceObserved:true,surfaceCoverage:artifact.capture.surfaceCoverage,
    frameCoverage:'all-retained',frameCount:1,retainedFrameCount:1});
   assert.ok(!Object.hasOwn(projected,'frames')&&!Object.hasOwn(projected,'metrics'));
   assert.doesNotMatch(JSON.stringify(projected),/FICTIONAL_CURSOR|tools\/list/);
  }
  const rejected=await send('/api/saved-surface',await fixture('absent'));assert.equal(rejected.status,400);
  assert.deepEqual(Object.keys(await rejected.json()),['error']);
  const badOrigin=await send('/api/saved-surface',await fixture('observed'),'https://fixture.invalid');
  assert.equal(badOrigin.status,403);
  const resumed=await send('/api/saved-surface',await fixture('observed'));assert.equal(resumed.status,200);
  // Fictional endpoint with no service. The scanner must not open any socket to it.
  sentinel=createServer(socket=>{connections++;socket.destroy();});const port=await listen(sentinel);
  const marker='SYNTHETIC_PRIVATE_PACKAGE_HINT';
  const config=await send('/api/config-review',{mcpServers:{fixture:{type:'http',url:'http://127.0.0.1:'+port+'/fictional',
   headers:{Authorization:'Bearer '+marker,Accept:'application/json'},oauthClientId:marker,oidc:true}}});
  assert.equal(config.status,200);const report=await config.json();
  assert.deepEqual(report.coverage.httpAuthHints,{httpServers:1,headerServers:1,headerEntries:2,oauthHintServers:1,oidcRequestedServers:1});
  assert.doesNotMatch(JSON.stringify(report),new RegExp(marker));assert.equal(connections,0);
 }finally{
  if(running){running.child.kill();await running.ended;}
  if(sentinel)await close(sentinel);
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-saved-portable-'));
  await rm(target,{recursive:true,force:true});
 }
});
