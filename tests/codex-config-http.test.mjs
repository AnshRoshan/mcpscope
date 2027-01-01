import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {request as httpRequest,createServer} from 'node:http';
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {setTimeout as sleep,setImmediate as nextTurn} from 'node:timers/promises';
import {start} from '../server.mjs';
import {projectCodexToml} from '../tools/codex-config-projection.mjs';

const TOML='[mcp_servers.fixture]\ncommand="fictional-command"\n';
const JSON_REVIEW='{"mcpServers":{}}',marker='FICTIONAL_PRIVATE_HTTP_TOML';
async function harness(options,run){
 const server=await start(0,options),authority='127.0.0.1:'+server.address().port,base='http://'+authority;
 assert.equal(server.address().address,'127.0.0.1');
 const send=async(body=TOML,path='/api/codex-config',headers={})=>{
  const res=await fetch(base+path,{method:'POST',headers:{origin:base,'content-type':path==='/api/codex-config'?'application/toml':'application/json',...headers},body});
  return {status:res.status,body:await res.text(),headers:res.headers};
 };
 try{await run({server,authority,base,send});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
function rawStatus(port,headers,body=TOML,path='/api/codex-config'){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});let response='';
  socket.setTimeout(3000,()=>socket.destroy(Error('Synthetic socket deadline')));
  socket.on('connect',()=>socket.write(['POST '+path+' HTTP/1.1',...headers,'Connection: close','',''].join('\r\n')+body));
  socket.on('data',chunk=>response+=chunk.toString('utf8'));socket.on('error',reject);
  socket.on('close',()=>resolve(Number(response.match(/^HTTP\/1\.1 (\d+)/)?.[1])));
 });
}
function chunked(port,base){
 let req;
 const result=new Promise(resolve=>{
  req=httpRequest({host:'127.0.0.1',port,path:'/api/codex-config',method:'POST',agent:false,headers:{origin:base,'content-type':'application/toml','transfer-encoding':'chunked'}},res=>{
   const parts=[];res.on('data',p=>parts.push(p));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(parts).toString('utf8')}));res.on('error',()=>resolve({aborted:true}));
  });
  req.on('error',()=>resolve({aborted:true}));req.setTimeout(4000,()=>req.destroy(Error('Synthetic socket deadline')));
 });
 return {req,result};
}
test('explicit native route shares loopback origin/admission protections and does not broaden existing JSON review media type',async()=>{
 await harness({},async({server,authority,base,send})=>{
  const port=server.address().port,common=['Host: '+authority,'Origin: '+base,'Content-Type: application/toml','Content-Length: '+Buffer.byteLength(TOML)];
  assert.equal(await rawStatus(port,common),200);
  for(const headers of [[...common,'Origin: '+base],[...common,'Host: '+authority],[...common,'Content-Type: application/toml'],common.filter(v=>!v.startsWith('Origin:')),common.map(v=>v.startsWith('Origin:')?'Origin: https://fixture.invalid':v),common.map(v=>v.startsWith('Host:')?'Host: fixture.invalid':v)]){
   assert.equal(await rawStatus(port,headers),403);
  }
  for(const type of ['application/json','text/plain','multipart/form-data','application/x-www-form-urlencoded'])assert.equal((await send(TOML,'/api/codex-config',{'content-type':type})).status,403);
  assert.equal((await send(JSON_REVIEW,'/api/config-review',{'content-type':'application/toml'})).status,403);
  assert.equal((await send(TOML,'/api/config-review')).status,400);
  assert.equal((await send(TOML,'/api/codex-config',{'content-type':'Application/TOML; charset=UTF-8'})).status,200);
  assert.equal((await send(JSON_REVIEW,'/api/config-review')).status,200);
 });
});
test('native HTTP result equals actual parser, fixed error never echoes values, exact strict UTF-8 bytes, no configured endpoint contact',async()=>{
 let connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 try{await harness({},async({server,base,authority,send})=>{
  const fixture=(await readFile(new URL('../docs/examples/codex-mcp.toml',import.meta.url),'utf8')).replace('https://example.invalid/FICTIONAL_PRIVATE_ENDPOINT','http://127.0.0.1:'+sentinel.address().port+'/'+marker);
  const actual=await send(fixture);assert.equal(actual.status,200);assert.deepEqual(JSON.parse(actual.body),projectCodexToml(fixture));
  assert.equal(actual.headers.get('cache-control'),'no-store');assert.match(actual.headers.get('content-security-policy'),/connect-src 'self'/);
  assert.doesNotMatch(actual.body,/FICTIONAL_PRIVATE|fictional-runtime|127\.0\.0\.1|fictional\.local/);
  assert.equal(connections,0);assert.equal(requests,0);
  const empty='[mcp_servers]\n#',exact=empty+'x'.repeat(65536-Buffer.byteLength(empty));
  assert.equal((await send(exact)).status,200);assert.equal((await send(exact+'x')).status,413);
  const multibyte=empty+'é'.repeat(Math.floor((65536-Buffer.byteLength(empty))/2));assert.ok(Buffer.byteLength(multibyte)<=65536);assert.equal((await send(multibyte)).status,200);assert.equal((await send(multibyte+'éé')).status,413);
  const h=['Host: '+authority,'Origin: '+base,'Content-Type: application/toml','Content-Length: 65537'];assert.equal(await rawStatus(server.address().port,h,'x'),413);
  const oversized=chunked(server.address().port,base);try{oversized.req.write(Buffer.alloc(65536,120));oversized.req.end('x');assert.equal((await oversized.result).status,413);}finally{oversized.req.destroy();}
  const bad=[
   Buffer.from([0xff]),'{"mcp_servers":{}}','model="'+marker+'"\n'+TOML,'[mcp_servers.f]\ncommand="'+marker,
   '[mcp_servers.f]\ncommand="x"\nurl="https://example.invalid/'+marker+'"','[mcp_servers.constructor]\ncommand="'+marker+'"',
   '[mcp_servers.f]\ncommand="x"\nunknown_policy="'+marker+'"'
  ];
  for(const raw of bad){const res=await send(raw);assert.equal(res.status,400);assert.doesNotMatch(res.body,new RegExp(marker));assert.deepEqual(Object.keys(JSON.parse(res.body)),['error']);}
  assert.equal((await send()).status,200);assert.equal((await send(JSON_REVIEW,'/api/config-review')).status,200);
 });}finally{sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));}
});
test('partial upload occupies an existing shared review slot, times out, and releases it for subsequent JSON and TOML reviews',async()=>{
 await harness({bodyTimeoutMs:1000},async({server,base,send})=>{
  const seen=once(server,'request'),held=chunked(server.address().port,base);
  try{held.req.write('[mcp_servers');await seen;assert.equal((await send(JSON_REVIEW,'/api/config-review')).status,429);assert.equal((await held.result).status,408);assert.equal((await send()).status,200);}
  finally{held.req.destroy();}
  const seen2=once(server,'request'),abandoned=chunked(server.address().port,base);
  try{abandoned.req.write('[mcp_servers');const [incoming]=await seen2;const aborted=once(incoming,'aborted');abandoned.req.destroy();await aborted;await abandoned.result;await nextTurn();assert.equal((await send(JSON_REVIEW,'/api/config-review')).status,200);}finally{abandoned.req.destroy();}
  const seen3=once(server,'request'),disconnected=chunked(server.address().port,base);
  try{disconnected.req.write(TOML);const [incoming,response]=await seen3;const closed=once(response,'close');incoming.once('end',()=>disconnected.req.destroy());disconnected.req.end();await closed;await disconnected.result;await sleep(200);assert.equal((await send()).status,200);}finally{disconnected.req.destroy();}
 });
});
test('native parser deadline releases slot; CLI timeout remains bounded and no parser stdout or details are returned',async()=>{
 await harness({workerTimeoutMs:1},async({send})=>{
  const one=await send();assert.equal(one.status,504);assert.match(one.body,/processing time limit/);
  assert.equal((await send()).status,504);assert.equal((await send(JSON_REVIEW,'/api/config-review')).status,504);
 });
});
