import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {start} from '../server.mjs';
import {scan} from '../tools/engine.mjs';
import {projectBaseline} from '../tools/artifact.mjs';

const limit=1024*1024;
const valid=()=>JSON.parse(JSON.stringify(scan({mcpServers:{fixture:{tools:[{name:'read_email'},{name:'send_message'}]},selector:{tools:['*']}}})));
async function withServer(options,run){
 const server=await start(0,options);const port=server.address().port,base='http://127.0.0.1:'+port;
 assert.equal(server.address().address,'127.0.0.1');
 const send=async(body,headers={},path='/api/config-baseline')=>{
  const res=await fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json',...headers},body});
  return {status:res.status,body:await res.text()};
 };
 try{await run({server,port,base,send});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
function chunked(port,base){
 let req;
 const result=new Promise(resolve=>{
  req=httpRequest({host:'127.0.0.1',port,path:'/api/config-baseline',method:'POST',agent:false,headers:{origin:base,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{
   const parts=[];res.on('data',p=>parts.push(p));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(parts).toString('utf8'),connection:res.headers.connection}));res.on('error',e=>resolve({error:e.code||e.message}));
  });
  req.on('error',e=>resolve({error:e.code||e.message}));req.setTimeout(4000,()=>req.destroy(new Error('Synthetic socket deadline.')));
 });
 return {req,result};
}
function rawStatus(port,headers,body=''){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});let response='';
  socket.setTimeout(4000,()=>socket.destroy(new Error('Synthetic socket deadline.')));
  socket.on('connect',()=>socket.write(['POST /api/config-baseline HTTP/1.1',...headers,'Connection: close','',''].join('\r\n')+body));
  socket.on('data',chunk=>response+=chunk.toString('utf8'));socket.on('error',reject);
  socket.on('close',()=>resolve(Number(response.match(/^HTTP\/1\.1 (\d+)/)?.[1])));
 });
}

test('actual worker baseline accepts valid artifact and returns only allowlisted current-version projection',async()=>{
 await withServer({},async({send})=>{
  const report=valid();const marker='SYNTHETIC_UNRETAINED_REPORT_VALUE';
  report.extra=marker;report.coverage.analyzed=marker;report.findings[0].title=marker;
  const imported=await send(JSON.stringify(report));
  assert.equal(imported.status,200);
  assert.deepEqual(JSON.parse(imported.body),projectBaseline(report));
  assert.ok(!imported.body.includes(marker));
  assert.deepEqual(Object.keys(JSON.parse(imported.body)).sort(),['fingerprints','rulesVersion','schemaVersion','score','truncated']);
  delete report.coverage.toolSelection;
  assert.equal((await send(JSON.stringify(report))).status,200);
  const mismatch=await send(JSON.stringify({...report,rulesVersion:'99.0.0'}));
  assert.equal(mismatch.status,400);assert.match(mismatch.body,/rules version is incompatible/);
  for(const body of [JSON.stringify({...report,schemaVersion:2}),JSON.stringify({...report,score:101}),JSON.stringify({...report,findings:[report.findings[0],report.findings[0]]}),JSON.stringify({mcpServers:{}}),JSON.stringify({capture:{frames:[]}}),'{"note":"'+marker]){
   const broken=await send(body);assert.equal(broken.status,400);assert.match(broken.body,/Saved review could not be validated/);assert.ok(!broken.body.includes(marker));
  }
  assert.equal((await send(JSON.stringify(valid()))).status,200,'failed imports release admission slot');
 });
});

test('baseline endpoint uses shared strict security headers, UTF-8 decoding and 1MiB body budget',async()=>{
 await withServer({},async({port,base,send})=>{
  const text=JSON.stringify(valid()),common=['Host: 127.0.0.1:'+port,'Origin: '+base,'Content-Type: application/json','Content-Length: '+Buffer.byteLength(text)];
  assert.equal(await rawStatus(port,common,text),200);
  assert.equal(await rawStatus(port,[...common,'Origin: '+base],text),403);
  assert.equal(await rawStatus(port,common.map(x=>x.startsWith('Host:')?'Host: fixture.invalid':x),text),403);
  assert.equal((await send(text,{origin:'https://fixture.invalid'})).status,403);
  assert.equal((await send(text,{'content-type':'text/plain'})).status,403);
  const exact=text+' '.repeat(limit-Buffer.byteLength(text));
  assert.equal((await send(exact)).status,200);
  const declared=common.map(x=>x.startsWith('Content-Length:')?'Content-Length: '+(limit+1):x);
  assert.equal(await rawStatus(port,declared,'{'),413);
  const oversized=chunked(port,base);
  try{oversized.req.write(Buffer.alloc(limit,32));oversized.req.end(' ');const res=await oversized.result;assert.equal(res.status,413);assert.equal(res.connection,'close');}finally{oversized.req.destroy();}
  const encoding=await send(Buffer.concat([Buffer.from(text.slice(0,-1)+',"note":"'),Buffer.from([0xc3]),Buffer.from('"}')]));
  assert.equal(encoding.status,400);assert.match(encoding.body,/not valid UTF-8/);
  assert.equal((await send(text)).status,200);
 });
});

test('baseline shares admission, body timeout and worker deadline; no second concurrent reviewer',async()=>{
 await withServer({bodyTimeoutMs:1000},async({server,port,base,send})=>{
  const seen=once(server,'request');const held=chunked(port,base);
  try{
   held.req.write('{');await seen;
   assert.equal((await send('{}',{},'/api/config-review')).status,429);
   const expired=await held.result;assert.equal(expired.status,408);
   assert.equal((await send(JSON.stringify(valid()))).status,200);
  }finally{held.req.destroy();}
  const next=once(server,'request'),partial=chunked(port,base);
  try{partial.req.write('{');const [incoming]=await next;const aborted=once(incoming,'aborted');partial.req.destroy();await aborted;await partial.result;await nextTurn();assert.equal((await send(JSON.stringify(valid()))).status,200);}finally{partial.req.destroy();}
 });
 await withServer({workerTimeoutMs:1},async({send})=>{
  assert.equal((await send(JSON.stringify(valid()))).status,504);
  assert.equal((await send(JSON.stringify(valid()))).status,504,'worker deadline releases shared slot');
 });
});
test('actual baseline worker refuses a valid old query-masking artifact, accepts current review',async()=>{
 const {readFile}=await import('node:fs/promises'),old=await readFile(new URL('./fixtures/static-review-v1.0.0-query.json',import.meta.url),'utf8');
 await withServer({},async({send})=>{
  const rejected=await send(old);assert.equal(rejected.status,400);assert.match(JSON.parse(rejected.body).error,/incompatible/i);assert.doesNotMatch(rejected.body,/FICTIONAL_NOT_A_REAL_TOKEN/);
  const config=JSON.stringify({mcpServers:{fictional:{tools:[{name:'read_email',scope:'https://fixture.invalid/path?access_token=FICTIONAL_NOT_A_REAL_TOKEN'},{name:'send_message',scope:'local'}]}}});
  const reviewed=await send(config,{},'/api/config-review');assert.equal(reviewed.status,200);assert.doesNotMatch(reviewed.body,/FICTIONAL_NOT_A_REAL_TOKEN/);
  const accepted=await send(reviewed.body);assert.equal(accepted.status,200);assert.equal(JSON.parse(accepted.body).rulesVersion,'1.0.1');
 });
});
