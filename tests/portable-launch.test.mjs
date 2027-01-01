import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,stat,rename,rm,realpath} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join,basename,dirname,isAbsolute,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const env={PATH:dirname(process.execPath),...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
const node=(args,cwd=root,extra={})=>spawnSync(process.execPath,args,{cwd,env:{...env,...extra},encoding:'utf8',timeout:20000});
const listen=server=>new Promise((resolve,reject)=>{
 server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve(server.address().port));
});
const bind=port=>new Promise((resolve,reject)=>{
 const server=createServer(socket=>socket.destroy());server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server));
});
const close=server=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
async function freePort(){
 const probe=createServer(),port=await listen(probe);await close(probe);return port;
}
async function isolated(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-launch-')),packageDir=join(tmp,'portable workbench');
 try{
  const made=node(['scripts/package-standalone.mjs','--out',packageDir]);assert.equal(made.status,0,made.stderr);
  const verified=node([join(packageDir,'verify-package.mjs')],tmp);assert.equal(verified.status,0,verified.stderr);
  const manifest=JSON.parse(await readFile(join(packageDir,'FILES.sha256.json'),'utf8'));assert.ok(manifest['launch.mjs']);
  await assert.rejects(stat(join(packageDir,'node_modules')),{code:'ENOENT'});
  await fn(tmp,packageDir);
 }finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-launch-'));
  await rm(target,{recursive:true,force:true});
 }
}
function success(r){assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'')}
function refusal(r,pattern){assert.equal(r.error,undefined);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.match(r.stderr,pattern);assert.doesNotMatch(r.stderr,/\bat new \w+|\bat file:|\bstack trace\b/i);}

test('portable readiness from a different working directory validates explicit port, leaves no listener and makes no integrity claim',async()=>isolated(async(tmp,out)=>{
 const launch=join(out,'launch.mjs'),port=await freePort();
 const help=node([launch,'--help'],tmp);success(help);assert.match(help.stdout,/Node\.js 24\+/);assert.match(help.stdout,/--check/);
 const check=node([launch,'--check','--port',String(port)],tmp,{PORT:'not-the-port'});success(check);
 assert.match(check.stdout,new RegExp('Node\\.js '+process.versions.node.replaceAll('.','\\.')));
 assert.match(check.stdout,new RegExp('Loopback port '+port+' is available now'));
 assert.match(check.stdout,/reports a local build; source commit unknown; source gate not asserted/);
 assert.match(check.stdout,/Readiness only/);assert.match(check.stdout,/integrity \(not authenticity\)/);assert.doesNotMatch(check.stdout,/MCPscope local workbench: http/);
 const rebind=await bind(port);await close(rebind);
 const fromEnv=node([launch,'--check'],tmp,{PORT:String(port)});success(fromEnv);assert.match(fromEnv.stdout,new RegExp('Loopback port '+port));
 for(const args of [['--port','0'],['--port','65536'],['--port','1e3'],['--port','4317','--port','4318'],['--check','--check'],['--host','0.0.0.0'],['--port'],['--help','--check']]){
  refusal(node([launch,...args],tmp),/Choose a whole port|Invalid option/);
 }
 refusal(node([launch,'--check'],tmp,{PORT:'SYNTHETIC_PRIVATE_PORT'}),/Choose a whole port/);
 assert.doesNotMatch((await readFile(join(out,'START-HERE.md'),'utf8')),/install global/i);
 assert.match(await readFile(join(out,'START-HERE.md'),'utf8'),/node launch\.mjs --check/);
}));
test('occupied loopback port requests are actionable and never contact or terminate the existing listener',async()=>isolated(async(tmp,out)=>{
 const launch=join(out,'launch.mjs');let connections=0;
 const sentinel=createServer(socket=>{connections++;socket.destroy();}),port=await listen(sentinel);
 try{
  for(const args of [['--check','--port',String(port)],['--port',String(port)]]){
   const r=node([launch,...args],tmp);refusal(r,new RegExp('Loopback port '+port+' is already in use'));assert.match(r.stderr,/Leave the other process alone/);
  }
  assert.equal(connections,0);assert.equal(sentinel.listening,true);assert.equal(sentinel.address().port,port);
 }finally{await close(sentinel);}
}));
test('missing portable worker fails before launch or port probing, without a misleading readiness message',async()=>isolated(async(tmp,out)=>{
 const launch=join(out,'launch.mjs'),port=await freePort();
 for(const file of ['review-worker.mjs','tools/codex-config-client.mjs','tools/codex-config-worker.mjs','PACKAGE-PROVENANCE.json']){
  const required=join(out,file),moved=required+'.disabled';await rename(required,moved);
  try{for(const args of [['--check','--port',String(port)],['--port',String(port)]])refusal(node([launch,...args],tmp),new RegExp('Package file missing, empty or linked: '+file.replaceAll('.','\\.')));}
  finally{await rename(moved,required);}
 }
 const rebind=await bind(port);await close(rebind);
}));

test('readiness refuses malformed or oversized provenance without echoing untrusted metadata',async()=>isolated(async(tmp,out)=>{
 const launch=join(out,'launch.mjs'),port=await freePort(),path=join(out,'PACKAGE-PROVENANCE.json');
 const original=await readFile(path),metadata=JSON.parse(original),marker='SYNTHETIC_PRIVATE_PROVENANCE';
 for(const body of [
  JSON.stringify({...metadata,extra:marker}),JSON.stringify({...metadata,packageVersion:marker}),JSON.stringify({...metadata,sourceCommit:'a'.repeat(40)}),
  JSON.stringify({...metadata,buildKind:'hosted-preview',sourceCommit:marker,sourceGate:'reported-passed'}),
  JSON.stringify({...metadata,sourceGate:'reported-passed'}),JSON.stringify({...metadata,schema:marker}),
  marker,Buffer.alloc(4097,32),Buffer.from([0xff,0xff])
 ]){
  await writeFile(path,body);const r=node([launch,'--check','--port',String(port)],tmp);
  refusal(r,/Invalid package provenance metadata/);assert.ok(!r.stderr.includes(marker));
 }
 await writeFile(path,original);success(node([launch,'--check','--port',String(port)],tmp));
 const rebound=await bind(port);await close(rebound);
}));

function waitForReady(child,base){
 return new Promise((resolve,reject)=>{
  let text='',errors='';
  const finish=(error)=>{clearTimeout(timer);child.stdout.off('data',onData);child.stderr.off('data',onErrorData);child.off('error',failed);child.off('exit',exited);error?reject(error):resolve(text);};
  const onData=chunk=>{text=(text+chunk.toString('utf8')).slice(-4096);if(text.includes('MCPscope local workbench: '+base+'\n')||text.includes('MCPscope local workbench: '+base+'\r\n'))finish();};
  const onErrorData=chunk=>{errors=(errors+chunk.toString('utf8')).slice(-4096);};
  const failed=error=>finish(error);
  const exited=code=>finish(Error('Portable launcher exited before readiness: '+code+' '+errors));
  const timer=setTimeout(()=>finish(Error('No owned loopback listener readiness message')),10000);
  child.stdout.on('data',onData);child.stderr.on('data',onErrorData);child.once('error',failed);child.once('exit',exited);
 });
}
test('real foreground portable launcher starts the existing local workbench from outside its directory and releases its owned port on stop',{timeout:40000},async()=>isolated(async(tmp,out)=>{
 const port=await freePort(),base='http://127.0.0.1:'+port,launch=join(out,'launch.mjs');
 const child=spawn(process.execPath,[launch,'--port',String(port)],{cwd:tmp,env:{...env,PORT:'other value'},stdio:['ignore','pipe','pipe']});
 const ended=new Promise(resolve=>{child.once('close',(code,signal)=>resolve({code,signal}));});
 let stdout='';
 try{
  stdout=await waitForReady(child,base);
  child.stdout.on('data',chunk=>{stdout=(stdout+chunk.toString('utf8')).slice(-4096);});child.stderr.resume();
  const health=await fetch(base+'/api/health',{signal:AbortSignal.timeout(8000)});assert.equal(health.status,200);assert.deepEqual(await health.json(),{status:'ok',mode:'loopback-only'});
  const page=await fetch(base+'/',{signal:AbortSignal.timeout(8000)});assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
  const review=await fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{"mcpServers":{}}',signal:AbortSignal.timeout(8000)});
  assert.equal(review.status,200);assert.equal((await review.json()).score,0);
  const native=await fetch(base+'/api/codex-config',{method:'POST',headers:{origin:base,'content-type':'application/toml'},body:'[mcp_servers.fixture]\ncommand="fictional-command"\nenabled_tools=[]',signal:AbortSignal.timeout(8000)});
  assert.equal(native.status,200);const inventory=await native.json();assert.equal(inventory.format,'codex-mcp-toml-declaration-inventory');assert.deepEqual(inventory.transport,{stdio:1,http:0});assert.equal(inventory.toolSelection.emptyAllowListServers,1);assert.ok(!Object.hasOwn(inventory,'score'));assert.doesNotMatch(JSON.stringify(inventory),/fictional-command/);
  const forbidden=await fetch(base+'/api/config-review',{method:'POST',headers:{origin:'https://fixture.invalid','content-type':'application/json'},body:'{"mcpServers":{}}'});
  assert.equal(forbidden.status,403);
  assert.ok(stdout.includes('MCPscope local workbench: '+base));
  // Windows child.kill terminates a test child; actual Ctrl+C is handled by
  // the foreground console. Unix SIGINT delivers the registered handler.
  assert.equal(child.kill('SIGINT'),true);
  const result=await ended;
  if(process.platform!=='win32'){assert.equal(result.code,0);assert.match(stdout,/MCPscope local workbench stopped/);}
  const rebind=await bind(port);await close(rebind);
 }finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
  await ended;
 }
}));
