import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
import {summarizeInitializeEvidence} from '../src/lib/initialize-evidence.ts';
const req=(id,version)=>({jsonrpc:'2.0',id,method:'initialize',params:{protocolVersion:version,clientInfo:{name:'FICTIONAL_PRIVATE_CLIENT'}}});
const res=(id,version)=>({jsonrpc:'2.0',id,result:{protocolVersion:version,serverInfo:{name:'FICTIONAL_PRIVATE_SERVER'}}});
test('actual worker retains typed-ID initialize correlation; projection does not interpret arbitrary version fields or echo unrecognized values',async()=>{
 const app=await start(0),base='http://127.0.0.1:'+app.address().port;
 const post=(text,format)=>fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional initialize',text,...(format?{format}:{})})});
 try{
  const capture=await post(JSON.stringify([[req(7,'2025-11-25'),req('7','FICTIONAL_PRIVATE_VERSION')],[res('7','2026-07-28'),res(7,'2025-06-18')],{jsonrpc:'2.0',id:8,method:'server/discover'},res(8,'2025-11-25'),req(9,'2025-03-26')]));
  assert.equal(capture.status,200);const actual=await capture.json(),e=summarizeInitializeEvidence(actual.frames);assert.deepEqual(actual.frames.map(f=>f.status),['ok','ok','ok','pending']);
  assert.equal(e.matchedResults,2);assert.equal(e.pending,1);assert.equal(e.differentRecognized,1);assert.equal(e.indeterminate,1);assert.equal(e.returned.unrecognized,1);assert.doesNotMatch(JSON.stringify(e),/FICTIONAL_PRIVATE|2026-07-28/);
  const row=(server,dir,rpc)=>({...rpc,_meta:{server,dir,ts:'2027-01-01T00:00:00.000Z'}});
  const rec=[row('FICTIONAL_A','send',req(1,'2025-11-25')),row('FICTIONAL_B','send',req(1,'2025-03-26')),row('FICTIONAL_A','recv',req(1,'2024-11-05')),row('FICTIONAL_A','send',res(1,'2024-11-05')),row('FICTIONAL_B','recv',res(1,'2025-03-26')),row('FICTIONAL_A','recv',res(1,'2025-06-18'))].map(JSON.stringify).join('\n');
  const recorded=await post(rec,'mcporter');assert.equal(recorded.status,200);const data=await recorded.json();assert.equal(data.captures.length,3);
  const scope=(server,initiator)=>summarizeInitializeEvidence(data.captures.find(c=>c.provenance.server===server&&c.provenance.initiator===initiator).frames);
  assert.equal(scope('server-1','send').differentRecognized,1);assert.equal(scope('server-1','recv').returned['2024-11-05'],1);assert.equal(scope('server-2','send').sameRecognized,1);
 }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});
