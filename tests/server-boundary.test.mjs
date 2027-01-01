import test from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {setImmediate as nextTurn,setTimeout as sleep} from 'node:timers/promises';
import {start} from '../server.mjs';

const VALID='{"mcpServers":{}}';
async function withServer(options,run){
 const server=await start(0,options);
 assert.equal(server.address().address,'127.0.0.1');
 const port=server.address().port,base='http://127.0.0.1:'+port,authority='127.0.0.1:'+port;
 const send=async(body=VALID,headers={})=>{
  const res=await fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json',...headers},body});
  return {status:res.status,body:await res.text()};
 };
 try{await run({server,port,base,authority,send});}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
function chunked(port,base){
 let req;
 const result=new Promise(resolve=>{
  req=httpRequest({host:'127.0.0.1',port,path:'/api/config-review',method:'POST',agent:false,headers:{origin:base,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{
   const parts=[];res.on('data',part=>parts.push(part));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(parts).toString('utf8'),connection:res.headers.connection}));res.on('error',e=>resolve({error:e.code||e.message}));
  });
  req.on('error',e=>resolve({error:e.code||e.message}));req.setTimeout(3000,()=>req.destroy(new Error('Synthetic fixture socket deadline.')));
 });
 return {req,result};
}
function rawStatus(port,headers,body=VALID){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});let response='';
  socket.setTimeout(3000,()=>socket.destroy(new Error('Raw fixture socket deadline.')));
  socket.on('connect',()=>socket.write(['POST /api/config-review HTTP/1.1',...headers,'Connection: close','',''].join('\r\n')+body));
  socket.on('data',chunk=>response+=chunk.toString('utf8'));
  socket.on('error',reject);
  socket.on('close',()=>resolve(Number(response.match(/^HTTP\/1\.1 (\d+)/)?.[1])));
 });
}

test('loopback admission rejects duplicate, missing, and foreign security headers',async()=>{
 await withServer({},async({port,base,authority,send})=>{
  const common=['Host: '+authority,'Origin: '+base,'Content-Type: application/json','Content-Length: '+Buffer.byteLength(VALID)];
  assert.equal(await rawStatus(port,common),200);
  assert.equal(await rawStatus(port,[...common,'Host: fixture.invalid']),403);
  assert.equal(await rawStatus(port,[...common,'Host: '+authority]),403);
  assert.equal(await rawStatus(port,[...common,'Origin: '+base]),403);
  assert.equal(await rawStatus(port,[...common,'Content-Type: text/plain']),403);
  assert.equal(await rawStatus(port,common.filter(h=>!h.startsWith('Origin:'))),403);
  assert.equal(await rawStatus(port,common.map(h=>h.startsWith('Host:')?'Host: fixture.invalid':h)),403);
  assert.equal((await send(VALID,{origin:'https://fixture.invalid'})).status,403);
  assert.equal((await send(VALID,{'content-type':'Application/JSON; charset=UTF-8'})).status,200);
  assert.equal((await send()).status,200,'header rejection must not consume the review slot');
 });
});
test('declared and chunked oversize return 413; malformed UTF-8 or JSON return 400, with recovery',async()=>{
 await withServer({},async({port,base,authority,send})=>{
  const tooLarge=['Host: '+authority,'Origin: '+base,'Content-Type: application/json','Content-Length: 200001'];
  assert.equal(await rawStatus(port,tooLarge,'{'),413,'declared oversize rejected before waiting for body');
  const oversized=chunked(port,base);
  try{
   oversized.req.write(Buffer.alloc(200000,120));oversized.req.end('x');
   const response=await oversized.result;assert.equal(response.status,413);assert.equal(response.connection,'close');
  }finally{oversized.req.destroy();}
  assert.equal((await send()).status,200);
  const badUtf8=Buffer.concat([Buffer.from('{"mcpServers":{},"note":"'),Buffer.from([0xc3]),Buffer.from('"}')]);
  const invalidEncoding=await send(badUtf8);assert.equal(invalidEncoding.status,400);assert.match(invalidEncoding.body,/not valid UTF-8/);
  const malformed=chunked(port,base);
  try{
   malformed.req.write('{"mcpServers":');malformed.req.end('SYNTHETIC_MALFORMED_ONLY');
   const response=await malformed.result;assert.equal(response.status,400);assert.ok(!response.body.includes('SYNTHETIC_MALFORMED_ONLY'));
  }finally{malformed.req.destroy();}
  assert.equal((await send()).status,200,'worker input failure must release the review slot');
 });
});
test('a single partial upload has an application deadline and cannot hold the review slot indefinitely',async()=>{
 await withServer({bodyTimeoutMs:1000},async({server,port,base,send})=>{
  const seen=once(server,'request');const held=chunked(port,base);
  try{
   held.req.write('{');await seen;
   assert.equal((await send()).status,429,'review slot is occupied during an admitted partial upload');
   const expired=await held.result;
   assert.equal(expired.status,408);assert.equal(expired.connection,'close');assert.match(expired.body,/deadline exceeded/);
   assert.equal((await send()).status,200,'deadline releases the review slot');
  }finally{held.req.destroy();}
 });
});
test('aborted partial body and disconnected completed request release the review slot',async()=>{
 await withServer({},async({server,port,base,send})=>{
  const seen=once(server,'request');const partial=chunked(port,base);
  try{
   partial.req.write('{');const [incoming]=await seen;
   const aborted=once(incoming,'aborted');partial.req.destroy();await aborted;await partial.result;await nextTurn();
   assert.equal((await send()).status,200);
  }finally{partial.req.destroy();}
  const nextSeen=once(server,'request');const abandoned=chunked(port,base);
  try{
   abandoned.req.write(VALID);
   const [incoming,response]=await nextSeen;const closed=once(response,'close');
   incoming.once('end',()=>abandoned.req.destroy());abandoned.req.end();
   await closed;await abandoned.result;
   // A disconnected request may be terminating its worker; it must not prevent a subsequent review.
   await sleep(250);assert.equal((await send()).status,200);
  }finally{abandoned.req.destroy();}
 });
});
test('worker deadline reports a bounded failure and subsequent requests are admitted',async()=>{
 await withServer({workerTimeoutMs:1},async({send})=>{
  const one=await send();assert.equal(one.status,504);assert.match(one.body,/processing time limit/);
  const two=await send();assert.equal(two.status,504,'worker timeout must release the review slot rather than return 429');
 });
 await assert.rejects(start(0,{bodyTimeoutMs:10001}),/Invalid review deadline/);
 await assert.rejects(start(0,{workerTimeoutMs:5001}),/Invalid review deadline/);
});
