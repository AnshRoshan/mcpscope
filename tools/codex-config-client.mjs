import {Worker} from 'node:worker_threads';
export const CODEX_TOML_LIMIT=65536;
const DEADLINE_MS=5000;
const failure=code=>Object.assign(Error('Codex TOML preflight failed; use a bounded sanitized MCP-only excerpt.'),{code});
export async function reviewCodexToml(raw,{signal,deadlineMs=DEADLINE_MS}={}){
 if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>CODEX_TOML_LIMIT)throw Object.assign(Error('Codex TOML exceeds limits'),{code:'INVALID'});
 if(!Number.isInteger(deadlineMs)||deadlineMs<1||deadlineMs>DEADLINE_MS)throw failure('INTERNAL');
 if(signal?.aborted)throw failure('ABORTED');
 // A dedicated local worker bounds parser faults, resource use and wall time.
 // No source path or inherited env/exec flags; incidental stderr/stdout stay suppressed.
 let worker;
 try{worker=new Worker(new URL('./codex-config-worker.mjs',import.meta.url),{
  workerData:raw,env:{},execArgv:[],stdout:true,stderr:true,
  resourceLimits:{maxOldGenerationSizeMb:48,maxYoungGenerationSizeMb:12,stackSizeMb:4}
 });}catch{throw failure('INTERNAL');}
 worker.stdout?.resume();worker.stderr?.resume();
 return new Promise((resolve,reject)=>{
  let done=false;const finish=async(value,code)=>{
   if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
   // A server admission slot is released only after this owned worker terminates.
   try{await worker.terminate();}catch{}
   if(value?.ok===true&&value.report?.schemaVersion===1&&value.report?.format==='codex-mcp-toml-declaration-inventory')resolve(value.report);
   else reject(failure(code));
  };
  const cancel=()=>void finish(null,'ABORTED');
  const timer=setTimeout(()=>void finish(null,'DEADLINE'),deadlineMs);
  worker.once('message',value=>void finish(value,value?.ok===false?'INVALID':'INTERNAL'));
  worker.once('error',()=>void finish(null,'INTERNAL'));worker.once('exit',()=>void finish(null,'INTERNAL'));
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 });
}
