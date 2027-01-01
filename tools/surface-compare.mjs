#!/usr/bin/env node
// Offline count-only comparison of two explicitly selected saved capture artifacts.
import {constants,existsSync,openSync,fstatSync,readSync,closeSync,lstatSync,writeFileSync} from 'node:fs';
import {Worker} from 'node:worker_threads';

const help=`Offline saved-surface comparison - Node.js 24+
  node tools/surface-compare.mjs <before-capture.json> <after-capture.json> [--out <new-summary.json>]
  node tools/surface-compare.mjs --help

Both inputs must be valid saved mcpscope/capture-1 artifacts with observed tool surfaces. Each regular UTF-8 file is limited to 1 MiB.
Writes a single count-only JSON comparison to stdout or, with --out, to a new file in an existing local directory.
Artifacts are independent, unauthenticated supplied evidence. Missing tools and changed fields do not establish same-server drift or compatibility.
No files are replayed, no servers contacted, no raw tool names, schemas, IDs, timestamps or payloads exported.
Exit 0 means a comparison was produced; errors exit 1. Source checkout: bun run build:standalone before using. Portable package: Node only.
`;
const maxBytes=1024*1024;
const messages={
 USAGE:'Invalid arguments. Use --help for usage.',
 INPUT:'Could not read both selected local regular UTF-8 files within the per-file 1 MiB limit.',
 WORKER:'Bundled review worker unavailable. Extract the complete package or build the source checkout.',
 REVIEW:'Saved surfaces could not be compared. Check capture-1 format, observed catalog, and review limits.',
 OUTPUT:'Could not create a new output file. Use a fresh filename in an existing local directory.',
 INCOMPLETE:'Writing the newly created output file failed. It may be incomplete; inspect it before retrying.'
};
class CliError extends Error{constructor(code){super(messages[code]);this.code=code;}}
const fail=code=>{throw new CliError(code)};
function local(path){
 return typeof path==='string'&&path.length>0&&!path.startsWith('-')&&!/^(?:[\\/]{2}|[A-Za-z][A-Za-z\d+.-]*:\/\/)/.test(path);
}
function readFile(path){
 let fd;
 try{
  if(!lstatSync(path).isFile())fail('INPUT');
  fd=openSync(path,constants.O_RDONLY|(constants.O_NONBLOCK??0)|(constants.O_NOFOLLOW??0));
  const info=fstatSync(fd);if(!info.isFile()||info.size>maxBytes)fail('INPUT');
  const bytes=Buffer.alloc(maxBytes+1);let n=0;
  while(n<bytes.length){const count=readSync(fd,bytes,n,bytes.length-n,null);if(!count)break;n+=count;}
  if(!n||n>maxBytes)fail('INPUT');
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n));
 }catch{fail('INPUT')}finally{if(fd!==undefined)closeSync(fd);}
}
async function compare(before,after){
 const source=existsSync(new URL('../package.json',import.meta.url));
 const url=new URL(source?'../dist/review-worker.mjs':'../review-worker.mjs',import.meta.url);
 if(!existsSync(url))fail('WORKER');
 const worker=new Worker(url,{workerData:{kind:'saved-surface-comparison',before,after},env:{},execArgv:[],stdout:true,stderr:true,
  resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32,stackSizeMb:4}});
 worker.stdout.resume();worker.stderr.resume();
 let timer;
 try{return await new Promise((resolve,reject)=>{
  const refused=()=>reject(new CliError('REVIEW'));
  timer=setTimeout(refused,5000);
  worker.once('message',value=>value?.ok===true?resolve(value.data):refused());
  worker.once('error',refused);worker.once('exit',refused);
 });}finally{clearTimeout(timer);await worker.terminate();}
}
function writeNew(path,text){
 let fd;try{fd=openSync(path,'wx',0o600);}catch{fail('OUTPUT');}
 try{writeFileSync(fd,text);}catch{fail('INCOMPLETE');}finally{try{closeSync(fd)}catch{fail('INCOMPLETE');}}
}
try{
 const args=process.argv.slice(2);
 if(args.length===1&&['--help','-h'].includes(args[0]))process.stdout.write(help);
 else{
  if(![2,4].includes(args.length)||!local(args[0])||!local(args[1])||(args.length===4&&(args[2]!=='--out'||!local(args[3]))))fail('USAGE');
  const summary=await compare(readFile(args[0]),readFile(args[1]));
  const text=JSON.stringify(summary)+'\n';
  if(!summary||summary.schema!=='mcpscope.saved-surface-comparison/1'||Buffer.byteLength(text)>16*1024)fail('REVIEW');
  if(args.length===4)writeNew(args[3],text);else process.stdout.write(text);
 }
}catch(error){
 const code=error instanceof CliError?error.code:'REVIEW';process.stderr.write(JSON.stringify({error:code,message:messages[code]})+'\n');process.exitCode=1;
}
