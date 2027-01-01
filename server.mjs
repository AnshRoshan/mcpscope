import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
const host='127.0.0.1';
const defaultPort=4317;
const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'};
const assets=new Map([['/', ['index.html','text/html; charset=utf-8']],['/app.js',['dist/main.js','text/javascript; charset=utf-8']],['/app.css',['src/app/globals.css','text/css; charset=utf-8']]]);
function json(res,status,value){res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));}
async function read(req,limit){const parts=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw Error('Request exceeds byte limit.');parts.push(chunk);}return Buffer.concat(parts).toString('utf8');}
function isolated(kind,body){
 return new Promise(resolve=>{
  const worker=new Worker(new URL('./review-worker.mjs',import.meta.url),{workerData:{kind,body},env:{},resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32,stackSizeMb:4}});
  let done=false;const finish=v=>{if(done)return;done=true;clearTimeout(timer);void worker.terminate();resolve(v);};
  const timer=setTimeout(()=>finish({ok:false,error:'Review exceeded the processing time limit. Split the input and retry.'}),5000);
  worker.on('message',finish);worker.on('error',()=>finish({ok:false,error:'Review exceeded safe limits or could not be completed.'}));worker.on('exit',()=>finish({ok:false,error:'Review process ended before producing a result.'}));
 });
}
export async function start(port=defaultPort){
 let active=false;const server=createServer(async(req,res)=>{
  const authority=host+':'+server.address().port;
  if(req.headers.host!==authority)return json(res,403,{error:'Only the local loopback address is allowed.'});
  const url=req.url;
  if(req.method==='GET'&&assets.has(url)){
   try{const [path,mime]=assets.get(url);const data=await readFile(new URL('./'+path,import.meta.url));res.writeHead(200,{...headers,'Content-Type':mime});res.end(data);}catch{json(res,503,{error:'Application assets not built. Run bun run build.'});}return;
  }
  if(req.method==='GET'&&url==='/api/health')return json(res,200,{status:'ok',mode:'loopback-only'});
  if(req.method!=='POST'||!['/api/config-review','/api/capture'].includes(url))return json(res,404,{error:'Not found.'});
  if(req.headers.origin!=='http://'+authority||req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,403,{error:'Only same-origin JSON review requests are allowed.'});
  if(active)return json(res,429,{error:'A review is already running. Retry shortly.'});
  active=true;
  try{const kind=url==='/api/config-review'?'config':'capture';const limit=kind==='config'?200000:2*1024*1024;
   if(Number(req.headers['content-length'])>limit){req.resume();return json(res,413,{error:'Request exceeds byte limit.'});}
   const body=await read(req,limit);const result=await isolated(kind,body);return result.ok?json(res,200,result.data):json(res,400,{error:result.error});
  }catch{return json(res,413,{error:'Request exceeds review limits.'});}finally{active=false;}
 });
 server.requestTimeout=10000;server.headersTimeout=5000;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return server;
}
if(process.argv[1]&&new URL(import.meta.url).pathname.toLowerCase().endsWith('server.mjs')&&process.argv[1].replace(/\\/g,'/').endsWith('/server.mjs')){
 const port=Number(process.env.PORT||defaultPort);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
 await start(port);console.log('MCPscope local workbench: http://'+host+':'+port);
}
