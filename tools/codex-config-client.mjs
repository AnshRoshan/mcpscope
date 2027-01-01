import {Worker} from 'node:worker_threads';
export const CODEX_TOML_LIMIT=65536;
const DEADLINE_MS=5000;
export async function reviewCodexToml(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>CODEX_TOML_LIMIT)throw Error('Codex TOML exceeds limits');
 // A dedicated local worker bounds parser faults, resource use and wall time.
 // No source path or inherited env/exec flags; incidental stderr/stdout stay suppressed.
 const worker=new Worker(new URL('./codex-config-worker.mjs',import.meta.url),{
  workerData:raw,env:{},execArgv:[],stdout:true,stderr:true,
  resourceLimits:{maxOldGenerationSizeMb:48,maxYoungGenerationSizeMb:12,stackSizeMb:4}
 });
 worker.stdout?.resume();worker.stderr?.resume();
 return new Promise((resolve,reject)=>{
  let done=false;const finish=async value=>{
   if(done)return;done=true;clearTimeout(timer);try{await worker.terminate();}catch{}
   if(value?.ok===true&&value.report?.schemaVersion===1&&value.report?.format==='codex-mcp-toml-declaration-inventory')resolve(value.report);
   else reject(Error('Codex TOML preflight failed; use a bounded sanitized MCP-only excerpt.'));
  };
  const timer=setTimeout(()=>void finish(null),DEADLINE_MS);
  worker.once('message',value=>void finish(value));worker.once('error',()=>void finish(null));worker.once('exit',()=>void finish(null));
 });
}
