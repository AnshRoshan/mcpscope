// Explicit foreground launch for an already extracted MCPscope portable folder.
// This script is copied to launch.mjs at package creation. It never installs,
// downloads, opens a browser, discovers client configs or changes system settings.
import {lstat,realpath,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createServer as createProbe} from 'node:net';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';

const host='127.0.0.1',defaultPort=4317;
const help=`MCPscope portable launcher - Node.js 24+
  node launch.mjs [--port N]
  node launch.mjs --check [--port N]
  node launch.mjs --help

Launches the bundled workbench in the foreground on 127.0.0.1 only.
Default port 4317; --port overrides PORT and the default. Open the printed URL yourself; Ctrl+C stops the workbench.
--check checks the local runtime, required package files, reported source provenance and whether the requested loopback port can be bound momentarily. It does not start the workbench or prove the port will remain available.
For integrity of a fresh package, separately run node verify-package.mjs. Integrity is not authenticity.
No installation, browser startup, background service or external connection.
`;
class LaunchError extends Error{}
const fail=message=>{throw new LaunchError(message)};
function options(args){
 let check=false,port,hasPort=false;
 for(let i=0;i<args.length;i++){
  if(args[i]==='--check'&&!check)check=true;
  else if(args[i]==='--port'&&!hasPort&&i+1<args.length){hasPort=true;port=args[++i];}
  else fail('Invalid option. Run node launch.mjs --help.');
 }
 const supplied=port??(process.env.PORT||String(defaultPort));
 if(!/^[1-9][0-9]{0,4}$/.test(supplied)||Number(supplied)>65535)fail('Choose a whole port from 1 to 65535 with --port N or PORT.');
 return {check,port:Number(supplied)};
}
function requireRuntime(){
 const major=Number(process.versions.node.split('.')[0]);
 if(!Number.isInteger(major)||major<24)fail('Node.js 24 or newer is required. Check node --version and use an already installed compatible Node executable.');
}
const required=['FILES.sha256.json','PACKAGE-PROVENANCE.json','verify-package.mjs','server.mjs','review-worker.mjs','tools/codex-config-client.mjs','tools/codex-config-worker.mjs','index.html','dist/main.js','src/app/globals.css'];
async function packageRoot(){
 // Resolve the launcher directory, never search the current working directory.
 const root=await realpath(fileURLToPath(new URL('./',import.meta.url)));
 const dirs=new Set();
 for(const file of required){
  const parts=file.split('/');
  for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
 }
 for(const dir of dirs){
  try{const info=await lstat(join(root,dir));if(!info.isDirectory()||info.isSymbolicLink())throw Error('Not a directory');}
  catch{fail('Package directory missing or linked: '+dir+'. Extract the complete named portable ZIP into a fresh folder.');}
 }
 for(const file of required){
  try{const info=await lstat(join(root,file));if(!info.isFile()||info.isSymbolicLink()||info.size===0)throw Error('Not a package file');}
  catch{fail('Package file missing, empty or linked: '+file+'. Extract the complete named portable ZIP into a fresh folder.');}
 }
 return root;
}
// The metadata is untrusted package data. Read a bounded regular file and
// display only strict allowlisted enums, version and commit; never raw text.
async function provenanceSummary(root){
 const invalid=()=>fail('Invalid package provenance metadata. Extract the complete named portable ZIP into a fresh folder.');
 const path=join(root,'PACKAGE-PROVENANCE.json'),limit=4096;
 let fd,metadata;
 try{
  fd=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const stat=await fd.stat();if(!stat.isFile()||stat.size>limit)invalid();
  const bytes=Buffer.alloc(limit+1);let n=0;
  while(n<bytes.length){
   const {bytesRead}=await fd.read(bytes,n,bytes.length-n,null);if(!bytesRead)break;n+=bytesRead;
  }
  if(!n||n>limit)invalid();
  metadata=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n)));
 }catch{invalid();}finally{if(fd)await fd.close();}
 const keys=['schema','packageVersion','buildKind','sourceCommit','sourceGate'];
 const validVersion=v=>typeof v==='string'&&v.length<=64&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(v);
 if(!metadata||typeof metadata!=='object'||Array.isArray(metadata)||Object.keys(metadata).length!==keys.length||
    keys.some(k=>!Object.hasOwn(metadata,k))||metadata.schema!=='mcpscope.package-provenance/1'||!validVersion(metadata.packageVersion))invalid();
 const {packageVersion,buildKind,sourceCommit,sourceGate}=metadata;
 if(buildKind==='local'&&sourceCommit===null&&sourceGate==='not-asserted')
  return 'Package '+packageVersion+' reports a local build; source commit unknown; source gate not asserted.';
 if(buildKind==='hosted-preview'&&typeof sourceCommit==='string'&&/^[a-f0-9]{40}$/.test(sourceCommit)&&sourceGate==='reported-passed')
  return 'Package '+packageVersion+' reports hosted preview source '+sourceCommit+'; source gate reported passed (not independently verified).';
 return invalid();
}
function probe(port){
 // Momentarily reserve just the proposed loopback port. No HTTP handler or
 // outbound request is used. Destroy a local accidental connection.
 const member=createProbe(socket=>socket.destroy());
 return new Promise((resolve,reject)=>{
  member.once('error',reject);
  member.listen({host,port,exclusive:true},()=>member.close(error=>error?reject(error):resolve()));
 });
}
function explain(error,port){
 if(error?.code==='EADDRINUSE')return 'Loopback port '+port+' is already in use. Leave the other process alone; choose another port with --port N.';
 if(error?.code==='EACCES'||error?.code==='EPERM')return 'Cannot bind loopback port '+port+'. Choose another available port above 1023 with --port N; do not use administrator privileges.';
 if(error instanceof LaunchError)return error.message;
 return 'Cannot start or check this portable package. Verify the complete fresh extraction with node verify-package.mjs and try again.';
}
function startForeground(app,port){
 let stopping=false;
 const stop=(exitCode=0)=>{
  if(stopping)return;stopping=true;process.exitCode=exitCode;
  // Stop accepting connections first, then terminate any review/request on
  // this owned listener. The workbench's normal abort handling cancels workers.
  app.close(()=>{
   process.off('SIGINT',interrupt);process.off('SIGTERM',interrupt);
   if(exitCode===0)process.stdout.write('MCPscope local workbench stopped.\n');
  });
  app.closeAllConnections();
 };
 const interrupt=()=>stop();
 process.on('SIGINT',interrupt);process.on('SIGTERM',interrupt);
 app.on('error',()=>{process.stderr.write('Local listener failed; stopping the workbench.\n');stop(1);});
 process.stdout.write('MCPscope local workbench: http://'+host+':'+port+'\nOpen this address yourself. Press Ctrl+C to stop.\n');
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length===1&&['--help','-h'].includes(args[0])){process.stdout.write(help);return;}
 let selected;
 try{
  requireRuntime();selected=options(args);const root=await packageRoot();
  if(selected.check){
   const provenance=await provenanceSummary(root);
   await probe(selected.port);
   process.stdout.write('Node.js '+process.versions.node+'; required portable files present.\n'+provenance+'\nLoopback port '+selected.port+' is available now. No workbench started.\nReadiness only; run node verify-package.mjs in a fresh folder to check file integrity (not authenticity). Compare reported source with trusted release notes.\n');
   return;
  }
  const {start}=await import(pathToFileURL(join(root,'server.mjs')).href);
  const app=await start(selected.port);startForeground(app,selected.port);
 }catch(error){
  process.stderr.write(explain(error,selected?.port??defaultPort)+'\n');process.exitCode=1;
 }
}
main().catch(()=>{process.stderr.write('Portable launcher could not complete.\n');process.exitCode=1;});
