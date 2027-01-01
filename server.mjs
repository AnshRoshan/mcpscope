import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {reviewCodexToml,CODEX_TOML_LIMIT} from './tools/codex-config-client.mjs';
const host='127.0.0.1';
const defaultPort=4317;
const BODY_TIMEOUT_MS=10000;
const WORKER_TIMEOUT_MS=5000;
const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'};
const assets=new Map([['/', ['index.html','text/html; charset=utf-8']],['/app.js',['dist/main.js','text/javascript; charset=utf-8']],['/app.css',['src/app/globals.css','text/css; charset=utf-8']]]);
function singleHeader(req,name){
 const values=req.headersDistinct[name];
 return values?.length===1?values[0]:undefined;
}
function json(res,status,value,close=false){
 if(res.destroyed||res.writableEnded||res.headersSent)return;
 res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...(close?{'Connection':'close'}:{})});
 res.end(JSON.stringify(value));
}
class BodyReadError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
function read(req,limit,deadlineMs){
 return new Promise((resolve,reject)=>{
  if(req.destroyed)return reject(new BodyReadError(null,'Request aborted.'));
  let bytes=0,parts=[],done=false;
  const finish=(error,body)=>{
   if(done)return;done=true;clearTimeout(timer);
   req.off('data',onData);req.off('end',onEnd);req.off('aborted',onAborted);
   parts=[];
   if(error){req.pause();reject(error);}else resolve(body);
  };
  const onData=chunk=>{
   bytes+=chunk.length;
   if(bytes>limit){finish(new BodyReadError(413,'Request exceeds byte limit.'));return;}
   parts.push(chunk);
  };
  const onEnd=()=>{
   try{finish(null,new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,bytes)));}
   catch{finish(new BodyReadError(400,'Request body is not valid UTF-8.'));}
  };
  const onAborted=()=>finish(new BodyReadError(null,'Request aborted.'));
  // Keep this listener until close; an aborted stream may emit error after aborted.
  const onError=()=>finish(new BodyReadError(req.aborted?null:400,'Request body could not be read.'));
  const onClose=()=>{if(!done)onAborted();req.off('error',onError);};
  // An application deadline releases the single review admission slot independently of Node's periodic socket checks.
  const timer=setTimeout(()=>finish(new BodyReadError(408,'Request body deadline exceeded.')),deadlineMs);
  req.on('error',onError);req.once('close',onClose);req.once('aborted',onAborted);req.once('end',onEnd);req.on('data',onData);
 });
}
function isolated(kind,body,signal,deadlineMs){
 if(signal.aborted)return Promise.resolve({ok:false,aborted:true});
 return new Promise(resolve=>{
  const internalError={ok:false,status:500,error:'Review exceeded safe limits or could not be completed.'};
  let worker;
  try{worker=new Worker(new URL('./review-worker.mjs',import.meta.url),{workerData:{kind,body},env:{},execArgv:[],stdout:true,stderr:true,resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32,stackSizeMb:4}});
   // Validator diagnostics may include supplied strings; keep them out of terminal logs.
   worker.stdout.resume();worker.stderr.resume();}
  catch{resolve(internalError);return;}
  let done=false;
  const finish=async value=>{
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);
   // Release the review slot only after its worker has terminated, including disconnect and timeout paths.
   try{await worker.terminate();}catch{/* worker may already have exited */}
   resolve(value);
  };
  const cancel=()=>{void finish({ok:false,aborted:true});};
  const timer=setTimeout(()=>{void finish({ok:false,status:504,error:'Review exceeded the processing time limit. Split the input and retry.'});},deadlineMs);
  worker.on('message',value=>{
   if(value?.ok===true&&Object.hasOwn(value,'data'))void finish(value);
   else if(value?.ok===false&&typeof value.error==='string')void finish({ok:false,status:400,error:value.error});
   else void finish(internalError);
  });
  worker.on('error',()=>{void finish(internalError);});
  worker.on('exit',()=>{void finish({ok:false,status:500,error:'Review process ended before producing a result.'});});
  signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
 });
}
function checkedDeadline(value,max){
 if(!Number.isInteger(value)||value<1||value>max)throw Error('Invalid review deadline.');
 return value;
}
export async function start(port=defaultPort,{bodyTimeoutMs=BODY_TIMEOUT_MS,workerTimeoutMs=WORKER_TIMEOUT_MS}={}){
 // A caller may shorten deadlines for an isolated acceptance test; never extend the production maxima.
 checkedDeadline(bodyTimeoutMs,BODY_TIMEOUT_MS);checkedDeadline(workerTimeoutMs,WORKER_TIMEOUT_MS);
 let active=false;
 const server=createServer({requestTimeout:BODY_TIMEOUT_MS,headersTimeout:5000,connectionsCheckingInterval:1000},async(req,res)=>{
  const authority=host+':'+server.address().port;
  if(singleHeader(req,'host')!==authority)return json(res,403,{error:'Only the local loopback address is allowed.'},true);
  // Read-only routes do not consume bodies. Reject their framing before serving assets or keeping the socket alive.
  if(req.method==='GET'&&(req.headersDistinct['transfer-encoding']?.length||Number(req.headers['content-length'])>0))return json(res,400,{error:'GET requests must not include a body.'},true);
  const url=req.url;
  if(req.method==='GET'&&assets.has(url)){
   try{
    const [path,mime]=assets.get(url);const data=await readFile(new URL('./'+path,import.meta.url));
    if(!res.destroyed){res.writeHead(200,{...headers,'Content-Type':mime});res.end(data);}
   }catch{json(res,503,{error:'Application assets not built. Run bun run build.'});}return;
  }
  if(req.method==='GET'&&url==='/api/health')return json(res,200,{status:'ok',mode:'loopback-only'});
  if(req.method!=='POST'||!['/api/config-review','/api/config-baseline','/api/saved-surface','/api/capture','/api/codex-config'].includes(url))return json(res,404,{error:'Not found.'},true);
  const contentType=singleHeader(req,'content-type')?.split(';')[0].trim().toLowerCase();
  const codex=url==='/api/codex-config';
  // TOML is admitted only at its explicit route and media type. Existing JSON-only review routes remain unchanged.
  if(singleHeader(req,'origin')!=='http://'+authority||contentType!==(codex?'application/toml':'application/json'))return json(res,403,{error:codex?'Only same-origin TOML review requests are allowed.':'Only same-origin JSON review requests are allowed.'},true);
  if(active)return json(res,429,{error:'A review is already running. Retry shortly.'},true);
  active=true;
  const controller=new AbortController();const onClose=()=>{if(!res.writableEnded)controller.abort();};res.once('close',onClose);
  try{
   const kind=codex?'codex':url==='/api/config-review'?'config':url==='/api/config-baseline'?'baseline':url==='/api/saved-surface'?'saved-surface':'capture';const limit=codex?CODEX_TOML_LIMIT:kind==='config'?200000:kind==='capture'?2*1024*1024:1024*1024;
   if(Number(req.headers['content-length'])>limit)return json(res,413,{error:'Request exceeds byte limit.'},true);
   const body=await read(req,limit,bodyTimeoutMs);
   if(codex){
    try{const data=await reviewCodexToml(body,{signal:controller.signal,deadlineMs:workerTimeoutMs});if(!controller.signal.aborted)return json(res,200,data);}
    catch(error){
     if(controller.signal.aborted||error?.code==='ABORTED')return;
     if(error?.code==='INVALID')return json(res,400,{error:'Invalid or unsupported Codex MCP TOML excerpt.'});
     if(error?.code==='DEADLINE')return json(res,504,{error:'Review exceeded the processing time limit. Split the input and retry.'});
     return json(res,500,{error:'Review exceeded safe limits or could not be completed.'});
    }
    return;
   }
   const result=await isolated(kind,body,controller.signal,workerTimeoutMs);
   if(result.aborted)return;
   return result.ok?json(res,200,result.data):json(res,result.status??400,{error:result.error});
  }catch(error){
   if(error instanceof BodyReadError){if(error.status!==null)return json(res,error.status,{error:error.message},true);return;}
   return json(res,500,{error:'Review could not be completed.'},true);
  }finally{res.off('close',onClose);active=false;}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return server;
}
if(process.argv[1]&&new URL(import.meta.url).pathname.toLowerCase().endsWith('server.mjs')&&process.argv[1].replace(/\\/g,'/').endsWith('/server.mjs')){
 const port=Number(process.env.PORT||defaultPort);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
 await start(port);console.log('MCPscope local workbench: http://'+host+':'+port);
}
