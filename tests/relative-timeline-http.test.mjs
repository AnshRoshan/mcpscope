import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
const req=id=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'FICTIONAL_TIMELINE_TOOL'}});
const res=id=>({jsonrpc:'2.0',id,result:{}});
const t=ms=>new Date(Date.UTC(2027,0,1)+ms).toISOString();
const w=(message,timestamp)=>({message,timestamp});
test('real worker emits optional interval evidence only for strict matched generic endpoint timestamps',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const rows=[w(req(1),t(0)),w(res(1),t(30)),w(req(2),'2027-01-01T00:00:00'),w(res(2),'2027-01-01T00:00:00.060'),w(req(3),'2027-02-30T00:00:00Z'),w(res(3),'2027-02-30T00:00:00.010Z'),w(req(4),t(80)),w(res(4),t(70)),w(req(5),t(90)),w(res(5),'2027-01-01T00:00:00.110-00:00'),w(req(6),t(110))];
  const r=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional strict intervals',text:rows.map(JSON.stringify).join('\n')})});
  assert.equal(r.status,200);const cap=await r.json();
  assert.deepEqual(cap.frames.map(f=>f.relativeTimingObserved),[true,undefined,undefined,undefined,undefined,undefined]);assert.deepEqual(cap.frames.map(f=>f.durationMs),[30,60,10,null,20,null]);assert.deepEqual(cap.frames.map(f=>f.status),['ok','ok','ok','ok','ok','pending']);
  assert.ok(cap.frames.every(f=>!Object.hasOwn(f,'responseTimestamp')&&!Object.hasOwn(f,'endTimestamp')));
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('real MCPorter worker flags only strict correlated intervals, retains independent server and initiator scopes',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 const row=(name,dir,ts,rpc)=>({...rpc,_meta:{server:name,dir,ts}});
 try{
  const rows=[row('FICTIONAL_SERVER_A','send',t(0),req(1)),row('FICTIONAL_SERVER_A','recv',t(20),res(1)),row('FICTIONAL_SERVER_B','send',t(5),req(1)),row('FICTIONAL_SERVER_B','recv',t(15),res(1)),row('FICTIONAL_SERVER_A','recv',t(10),req(2)),row('FICTIONAL_SERVER_A','send',t(12),res(2)),row('FICTIONAL_SERVER_A','send',t(40),req(3)),row('FICTIONAL_SERVER_A','recv','2027-01-01T00:00:00.050-00:00',res(3))];
  const send=async input=>fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({format:'mcporter',name:'Fictional scopes',text:input.map(JSON.stringify).join('\n')})});
  const r=await send(rows);assert.equal(r.status,200);const data=await r.json();assert.equal(data.captures.length,3);
  const scope=(server,initiator)=>data.captures.find(c=>c.provenance.server===server&&c.provenance.initiator===initiator);
  assert.deepEqual(scope('server-1','send').frames.map(f=>[f.relativeTimingObserved,f.durationMs]),[[true,20],[undefined,10]]);
  assert.deepEqual(scope('server-2','send').frames.map(f=>[f.relativeTimingObserved,f.durationMs]),[[true,10]]);
  assert.deepEqual(scope('server-1','recv').frames.map(f=>[f.relativeTimingObserved,f.durationMs]),[[true,2]]);
  assert.ok(data.captures.every(c=>c.provenance.sessionContinuity==='unknown'));assert.doesNotMatch(JSON.stringify(data),/FICTIONAL_SERVER_/);
  const malformed=[row('FICTIONAL_SERVER_A','send','2027-02-30T00:00:00Z',req(1)),row('FICTIONAL_SERVER_A','recv',t(1),res(1))];assert.equal((await send(malformed)).status,400);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('strict interval flag is backward-compatible with real saved-surface projection and never restores timeline state',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const send=(path,body)=>fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)});
  const tools=[{name:'fixture',inputSchema:{type:'object'}}];
  const rows=[w({jsonrpc:'2.0',id:1,method:'tools/list'},t(0)),w({jsonrpc:'2.0',id:1,result:{tools}},t(5)),w(req(2),t(10)),w(res(2),t(15))];
  const r=await send('/api/capture',{name:'Fictional catalog',text:rows.map(x=>JSON.stringify(x)).join('\n')});assert.equal(r.status,200);const cap=await r.json();
  assert.ok(cap.frames.every(f=>f.relativeTimingObserved===true));
  const artifact={format:'mcpscope/capture-1',partial:false,frameCoverage:'all-retained',capture:{name:cap.name,createdAt:new Date().toISOString(),frameCount:cap.frames.length,tools:cap.tools,anomalies:cap.anomalies,surfaceObserved:cap.surfaceObserved,surfaceCoverage:cap.surfaceCoverage},frames:cap.frames};
  const saved=await send('/api/saved-surface',artifact);assert.equal(saved.status,200);const projected=await saved.json();assert.deepEqual(projected.surface,tools);
  assert.ok(!Object.hasOwn(projected,'frames'));assert.doesNotMatch(JSON.stringify(projected),/relativeTimingObserved|responseTimestamp|endTimestamp/);
  const legacy={...artifact,frames:artifact.frames.map(({relativeTimingObserved,...f})=>f)};const old=await send('/api/saved-surface',legacy);assert.equal(old.status,200);assert.deepEqual(await old.json(),projected);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
