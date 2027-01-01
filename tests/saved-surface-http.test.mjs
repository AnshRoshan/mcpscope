import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {start} from '../server.mjs';
import {projectSavedSurface} from '../src/lib/saved-surface.ts';
const limit=1024*1024,marker='SYNTHETIC_UNRETAINED_SAVED_SURFACE';
async function withServer(options,fn){
 const server=await start(0,options),port=server.address().port,base='http://127.0.0.1:'+port;assert.equal(server.address().address,'127.0.0.1');
 const send=async(body,headers={},path='/api/saved-surface')=>{const res=await fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json',...headers},body});return {status:res.status,body:await res.text()};};
 try{await fn({server,port,base,send});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
function fixture(){return {format:'mcpscope/capture-1',redaction:'automatic pattern matching',partial:false,frameCoverage:'all-retained',capture:{name:'Fictional surface',createdAt:'2027-01-01T00:00:00.000Z',frameCount:1,tools:[{name:'fixture',description:'fictional',inputSchema:{type:'object'},outputSchema:false,annotations:{readOnlyHint:true},privateExtension:marker}],anomalies:[marker],surfaceObserved:true,surfaceCoverage:'observed'},frames:[{ordinal:0,rpcId:'1',method:'tools/call',toolName:'fixture',status:'ok',durationMs:null,timestamp:'',request:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture',arguments:{private:marker}}},response:{jsonrpc:'2.0',id:1,result:{structuredContent:{private:marker}}}}],inspection:{private:marker},metrics:{private:marker},resultIssues:[{private:marker}],extra:marker};}
function partialRequest(port,base){
 let req;const result=new Promise(resolve=>{req=httpRequest({host:'127.0.0.1',port,path:'/api/saved-surface',method:'POST',agent:false,headers:{origin:base,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{let body='';res.on('data',p=>body+=p);res.on('end',()=>resolve({status:res.statusCode,body,connection:res.headers.connection}));res.on('error',e=>resolve({error:e.code||e.message}));});req.on('error',e=>resolve({error:e.code||e.message}));req.setTimeout(4000,()=>req.destroy(new Error('Fictional socket deadline.')));});return {req,result};
}
function rawStatus(port,headers,body=''){
 return new Promise((resolve,reject)=>{const socket=createConnection({host:'127.0.0.1',port});let response='';socket.setTimeout(4000,()=>socket.destroy(new Error('Fictional socket deadline.')));socket.on('connect',()=>socket.write(['POST /api/saved-surface HTTP/1.1',...headers,'Connection: close','',''].join('\r\n')+body));socket.on('data',chunk=>response+=chunk.toString('utf8'));socket.on('error',reject);socket.on('close',()=>resolve(Number(response.match(/^HTTP\/1\.1 (\d+)/)?.[1])));});
}
test('actual saved-surface worker projects only supplied surface and coverage; never replays or returns frames',async()=>{
 await withServer({},async({send})=>{
  const artifact=fixture();const result=await send(JSON.stringify(artifact));assert.equal(result.status,200);const out=JSON.parse(result.body);
  assert.deepEqual(out,projectSavedSurface(artifact));assert.deepEqual(out,{kind:'saved-capture-surface',origin:'supplied-artifact',name:'Fictional surface',createdAt:'2027-01-01T00:00:00.000Z',surface:[{name:'fixture',description:'fictional',inputSchema:{type:'object'},outputSchema:false,annotations:{readOnlyHint:true}}],surfaceObserved:true,surfaceCoverage:'observed',frameCoverage:'all-retained',frameCount:1,retainedFrameCount:1});assert.ok(!result.body.includes(marker));
  const partial=fixture();partial.frames=[];partial.partial=true;partial.frameCoverage='partial-retained';partial.capture.surfaceCoverage='pagination-observed';partial.capture.provenance={format:'mcporter',server:'server-3',initiator:'recv',sessionContinuity:'unknown',lifecycleCount:2,private:marker};const scoped=await send(JSON.stringify(partial));assert.equal(scoped.status,200);assert.deepEqual(JSON.parse(scoped.body),projectSavedSurface(partial));assert.ok(!scoped.body.includes(marker));
  for(const invalid of [JSON.stringify({...artifact,format:'mcpscope/capture-2'}),JSON.stringify({...artifact,capture:{...artifact.capture,surfaceObserved:false}}),JSON.stringify({...artifact,partial:true}),'{"private":"'+marker,JSON.stringify({mcpServers:{}})]){
   const rejected=await send(invalid);assert.equal(rejected.status,400);assert.deepEqual(Object.keys(JSON.parse(rejected.body)),['error']);assert.ok(!rejected.body.includes(marker));
  }
  assert.equal((await send(JSON.stringify(artifact))).status,200,'invalid artifacts release admission');
  const legacy=await send(JSON.stringify({name:'Legacy fixture',text:JSON.stringify({tools:[{name:'fixture',inputSchema:{type:'object'}}]})}),{},'/api/capture');assert.equal(legacy.status,200);assert.ok(Array.isArray(JSON.parse(legacy.body).frames));
  const config=await send(JSON.stringify({mcpServers:{}}),{},'/api/config-review');assert.equal(config.status,200);assert.equal(JSON.parse(config.body).score,0);
 });
});
test('saved-surface route enforces shared strict headers, UTF-8 and exact 1 MiB body budget',async()=>{
 await withServer({},async({port,base,send})=>{
  const text=JSON.stringify(fixture()),common=['Host: 127.0.0.1:'+port,'Origin: '+base,'Content-Type: application/json','Content-Length: '+Buffer.byteLength(text)];
  assert.equal(await rawStatus(port,common,text),200);assert.equal(await rawStatus(port,[...common,'Origin: '+base],text),403);assert.equal(await rawStatus(port,common.map(x=>x.startsWith('Host:')?'Host: fixture.invalid':x),text),403);
  assert.equal((await send(text,{origin:'https://fixture.invalid'})).status,403);assert.equal((await send(text,{'content-type':'text/plain'})).status,403);
  assert.equal((await send(text+' '.repeat(limit-Buffer.byteLength(text)))).status,200);
  const declared=common.map(x=>x.startsWith('Content-Length:')?'Content-Length: '+(limit+1):x);assert.equal(await rawStatus(port,declared,'{'),413);
  const oversized=partialRequest(port,base);try{oversized.req.write(Buffer.alloc(limit,32));oversized.req.end(' ');const result=await oversized.result;assert.equal(result.status,413);assert.equal(result.connection,'close');}finally{oversized.req.destroy();}
  const invalidUtf8=await send(Buffer.concat([Buffer.from(text.slice(0,-1)+',"note":"'),Buffer.from([0xc3]),Buffer.from('"}')]));assert.equal(invalidUtf8.status,400);assert.match(invalidUtf8.body,/valid UTF-8/);assert.equal((await send(text)).status,200);
 });
});
test('saved-surface shares single review slot, body deadline, abort recovery and worker timeout',async()=>{
 await withServer({bodyTimeoutMs:1000},async({server,port,base,send})=>{
  const seen=once(server,'request'),held=partialRequest(port,base);try{held.req.write('{');await seen;assert.equal((await send('{}',{},'/api/config-review')).status,429);const expired=await held.result;assert.equal(expired.status,408);assert.equal((await send(JSON.stringify(fixture()))).status,200);}finally{held.req.destroy();}
  const next=once(server,'request'),partial=partialRequest(port,base);try{partial.req.write('{');const [incoming]=await next;const aborted=once(incoming,'aborted');partial.req.destroy();await aborted;await partial.result;await nextTurn();assert.equal((await send(JSON.stringify(fixture()))).status,200);}finally{partial.req.destroy();}
 });
 await withServer({workerTimeoutMs:1},async({send})=>{assert.equal((await send(JSON.stringify(fixture()))).status,504);assert.equal((await send(JSON.stringify(fixture()))).status,504);});
});

test('a genuine redacted capture name can expand beyond the original input length and still round-trip',async()=>{
 await withServer({},async({send})=>{
  const label='x://a@b '.repeat(10);assert.equal(label.length,80);
  const imported=await send(JSON.stringify({name:label,text:JSON.stringify({tools:[{name:'fixture',inputSchema:{type:'object'}}]})}),{},'/api/capture');assert.equal(imported.status,200);const capture=JSON.parse(imported.body);
  assert.ok(capture.name.length>80&&capture.name.length<=160);assert.ok(!capture.name.includes('x://a@b'));
  const exported={format:'mcpscope/capture-1',redaction:'automatic pattern matching; review before distribution',partial:false,frameCoverage:'all-retained',capture:{name:capture.name,createdAt:'2027-01-01T00:00:00.000Z',frameCount:capture.frames.length,tools:capture.tools,anomalies:capture.anomalies,surfaceObserved:capture.surfaceObserved,surfaceCoverage:capture.surfaceCoverage},frames:capture.frames,inspection:capture.inspection,resultIssues:capture.resultIssues};
  const saved=await send(JSON.stringify(exported));assert.equal(saved.status,200);const projected=JSON.parse(saved.body);assert.equal(projected.name,capture.name);assert.equal(projected.origin,'supplied-artifact');assert.ok(!saved.body.includes('x://a@b'));assert.deepEqual(projected.surface,[{name:'fixture',inputSchema:{type:'object'}}]);
 });
});
