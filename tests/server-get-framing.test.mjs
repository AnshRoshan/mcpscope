import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnection} from 'node:net';
import {start} from '../server.mjs';

function framedGet(port,path,framing,host='127.0.0.1:'+port){
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port});let response='';
  socket.setTimeout(2000,()=>socket.destroy(new Error('Fixture socket did not close.')));
  socket.on('connect',()=>socket.write(['GET '+path+' HTTP/1.1','Host: '+host,...framing,'',''].join('\r\n')));
  socket.on('data',chunk=>response+=chunk.toString('utf8'));
  socket.on('error',reject);
  socket.on('close',()=>resolve(response));
 });
}

test('read-only routes reject body framing before serving data or holding a connection',async()=>{
 const server=await start(0);const port=server.address().port,base='http://127.0.0.1:'+port;
 try{
  // Only headers are sent: rejection must not wait for the declared body or for a terminating chunk.
  for(const [path,framing] of [
   ['/api/health',['Content-Length: 2097153']],
   ['/',['Content-Length: 1']],
   ['/app.js',['Transfer-Encoding: chunked']],
   ['/app.css',['Transfer-Encoding: chunked']]
  ]){
   const response=await framedGet(port,path,framing);
   assert.match(response,/^HTTP\/1\.1 400 /);
   assert.match(response,/\r\nConnection: close\r\n/i);
   assert.match(response,/GET requests must not include a body/);
   assert.match(response,/\r\nCache-Control: no-store\r\n/i);
  }
  const foreign=await framedGet(port,'/api/health',['Content-Length: 1'],'fixture.invalid');
  assert.match(foreign,/^HTTP\/1\.1 403 /,'Host guard must still run first');
  const zero=await fetch(base+'/api/health',{headers:{'content-length':'0'}});
  assert.equal(zero.status,200);assert.equal((await zero.json()).mode,'loopback-only');
  const html=await fetch(base);assert.equal(html.status,200);assert.match(await html.text(),/MCPscope/);
  const reviewed=await fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{"mcpServers":{}}'});
  assert.equal(reviewed.status,200,'read-only rejection must not occupy review admission');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
