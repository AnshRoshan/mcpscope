import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';

const list=id=>({jsonrpc:'2.0',id,method:'tools/list'});
const ping=id=>({jsonrpc:'2.0',id,method:'ping'});
const call=(id,count)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture',arguments:{count}}});
const result=(id,result)=>({jsonrpc:'2.0',id,result});
const tool={name:'fixture',inputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}};
const cat=id=>result(id,{tools:[tool]});
const reply=(id,count)=>result(id,{structuredContent:{count}});
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};

test('actual local worker parses passive legacy generic batch captures without bogus catalog or false chronology',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 async function post(text,format){
  const r=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional legacy batch',text,...(format?{format}:{})})});return {status:r.status,body:await r.json()};
 }
 try{
  const batches=[[list(1),ping(2)],[result(2,{}),cat(1)]];
  for(const text of [JSON.stringify(batches),batches.map(b=>JSON.stringify(b)).join('\n')]){
   const r=await post(text);assert.equal(r.status,200);assert.deepEqual(r.body.frames.map(f=>[f.method,f.status]),[['tools/list','ok'],['ping','ok']]);
   assert.deepEqual(r.body.tools,[tool]);assert.deepEqual(r.body.inspection.violations,[]);
   assert.deepEqual(r.body.inputReviews,[]);assert.deepEqual(r.body.resultIssues,[]);
  }
  const wrapped=[{tools:[tool]},{timestamp:'2027-01-01T00:00:00.000Z',message:[call(7,1),call('7','invalid')]},{timestamp:'2027-01-01T00:00:00.020Z',payload:[reply('7','invalid'),reply(7,1)]}];
  const w=await post(JSON.stringify(wrapped));assert.equal(w.status,200);
  assert.deepEqual(w.body.frames.map(f=>[f.request.id,f.durationMs,f.status]),[[7,20,'ok'],['7',20,'ok']]);
  assert.deepEqual(w.body.inputReviews.map(x=>x.status),['valid','invalid']);assert.equal(w.body.resultIssues.length,1);assert.equal(w.body.resultIssues[0].ordinal,1);
  for(const requestBatch of [[call(7,1),list(8),changed],[changed,list(8),call(7,1)]]){
   const temporal=await post(JSON.stringify([{tools:[tool]},requestBatch,[cat(8),reply(7,1)],call(9,1),reply(9,1)]));
   assert.equal(temporal.status,200);assert.equal(temporal.body.tools.length,1);assert.ok(temporal.body.inputReviews.every(x=>x.reason==='schema-unobserved'));assert.ok(temporal.body.resultIssues.every(x=>x.reason==='catalog-unobserved'));
  }
  const duplicate=await post(JSON.stringify([[list(1),ping(2)],[cat(1),cat(1),result(2,{})]]));
  assert.equal(duplicate.status,200);assert.equal(duplicate.body.surfaceObserved,false);assert.deepEqual(duplicate.body.frames.map(f=>f.status),['ambiguous','ok']);
  const malformed=await post(JSON.stringify([[ping(1),{name:'SYNTHETIC_BAD'}]]));assert.equal(malformed.status,400);assert.doesNotMatch(JSON.stringify(malformed.body),/SYNTHETIC_BAD/);
  const explicit=await post(batches.map(b=>JSON.stringify(b)).join('\n'),'mcporter');assert.equal(explicit.status,400,'explicit MCPorter still needs recorder envelope metadata');
  const max=Array.from({length:1000},(_,i)=>ping(i));
  const bound=await post(JSON.stringify([max]));assert.equal(bound.status,200);assert.equal(bound.body.frames.length,1000);
  const over=await post(JSON.stringify([max,ping(1000)]));assert.equal(over.status,400);assert.deepEqual(Object.keys(over.body),['error']);
  const recovered=await post(JSON.stringify([ping(1),result(1,{})]));assert.equal(recovered.status,200);assert.equal(recovered.body.frames[0].status,'ok');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
