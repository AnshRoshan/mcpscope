import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';

const call=id=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'read_note'}});
const list=id=>({jsonrpc:'2.0',id,method:'tools/list'});
const result=(id,result)=>({jsonrpc:'2.0',id,result});
const tool={name:'read_note',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type:'integer'}},required:['value']}};
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};

test('worker reports temporal schema uncertainty rather than a future-schema violation, with no sidecar in response',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const post=async(body)=>{const res=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(res.status,200);return res.json();};
  const rows=[call(1),result(1,{structuredContent:{value:'historical'}}),changed,list(2),result(2,{tools:[tool]}),call(3),result(3,{structuredContent:{value:'invalid'}})];
  const generic=await post({name:'Fictional generic',text:JSON.stringify(rows)});
  assert.deepEqual(generic.frames.map(f=>f.status),['ok','notification','ok','ok']);
  assert.equal(generic.resultIssues.length,2);
  assert.equal(generic.resultIssues[0].ordinal,0);assert.equal(generic.resultIssues[0].reason,'catalog-unobserved');assert.match(generic.resultIssues[0].message,/no prior catalog/);
  assert.equal(generic.resultIssues[1].ordinal,3);assert.equal(generic.resultIssues[1].reason,undefined);assert.match(generic.resultIssues[1].message,/must be integer/);
  assert.ok(!Object.hasOwn(generic,'schemaEvidence'));
  const direction=['send','recv','recv','send','recv','send','recv'];
  const recording=rows.map((rpc,i)=>JSON.stringify({...rpc,_meta:{server:'SYNTHETIC_SERVER',dir:direction[i],ts:'2027-01-01T00:00:00.000Z'}})).join('\n');
  const scoped=await post({format:'mcporter',name:'Fictional recording',text:recording});
  const forward=scoped.captures.find(c=>c.provenance.initiator==='send');
  assert.deepEqual(forward.frames.map(f=>f.status),['ok','ok','ok']);
  assert.equal(forward.resultIssues.length,2);
  assert.equal(forward.resultIssues[0].ordinal,0);assert.equal(forward.resultIssues[0].reason,'catalog-unobserved');assert.match(forward.resultIssues[0].message,/no prior catalog/);
  assert.equal(forward.resultIssues[1].ordinal,2);assert.equal(forward.resultIssues[1].reason,undefined);assert.match(forward.resultIssues[1].message,/must be integer/);
  assert.doesNotMatch(JSON.stringify(scoped),/schemaEvidence|catalogChangeObservations|SYNTHETIC_SERVER/);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('1,000-message boundary: temporal skips are one per matched call, while real schema errors may exceed 1,000 and retain the existing final cap',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 async function post(rows){
  assert.equal(rows.length,1000);
  const r=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional output cap',text:JSON.stringify(rows)})});
  const text=await r.text();assert.ok(Buffer.byteLength(text)<8*1024*1024);
  return {status:r.status,value:JSON.parse(text)};
 }
 try{
  const pairs=Array.from({length:499},(_,i)=>[call(i+1),result(i+1,{structuredContent:{}})]).flat();
  const late=await post([...pairs,list(500),result(500,{tools:[tool]})]);
  assert.equal(late.status,200);assert.equal(late.value.frames.length,500);assert.equal(late.value.resultIssues.length,499);
  assert.ok(late.value.resultIssues.every(x=>x.reason==='catalog-unobserved'&&x.path==='/result'));
  assert.equal(late.value.inputReviews.length,499);
  const early=count=>[list(500),result(500,{tools:[{...tool,outputSchema:{type:'object',required:Array.from({length:count},(_,i)=>'field_'+i)}}]}),...pairs];
  const multi=await post(early(3));
  assert.equal(multi.status,200);assert.equal(multi.value.resultIssues.length,1497);
  assert.ok(multi.value.resultIssues.every(x=>x.reason===undefined&&x.path.startsWith('/result/structuredContent/field_')));
  const over=await post(early(5));assert.equal(over.status,400);assert.deepEqual(Object.keys(over.value),['error']);
  assert.doesNotMatch(over.value.error,/field_/);assert.match(over.value.error,/review limits/);
  const recovered=await post(early(1));assert.equal(recovered.status,200);assert.equal(recovered.value.resultIssues.length,499);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

// Exercise the actual worker with an error-shaped catalog response and later unpaged
// clearing. Stored aggregate definitions remain reviewable; they are not call-time evidence.
test('actual worker excludes failed catalogs and invalidates omitted definitions only on matched initial complete lists',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const request=(id)=>({...call(id),params:{name:'read_note',arguments:{count:'invalid'}}});
  const observed={...tool,inputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}};
  const failed={jsonrpc:'2.0',id:1,result:{tools:[observed],isError:true}};
  const rows=[list(1),failed,request(2),result(2,{structuredContent:{value:'invalid'}}),
   list(3),result(3,{tools:[observed]}),request(4),result(4,{structuredContent:{value:'invalid'}}),
   list(5),result(5,{tools:[]}),request(6),result(6,{structuredContent:{value:'invalid'}})];
  const send=async(body)=>{const r=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
  const check=c=>{
   assert.deepEqual(c.frames.map(f=>f.status),['tool error','ok','ok','ok','ok','ok']);
   assert.deepEqual(c.inputReviews.map(r=>[r.ordinal,r.status,r.reason]),[[1,'skipped','schema-unobserved'],[3,'invalid','schema-violation'],[5,'skipped','schema-unobserved']]);
   assert.deepEqual(c.resultIssues.map(r=>[r.ordinal,r.reason]),[[1,'catalog-unobserved'],[3,undefined],[5,'catalog-unobserved']]);
   assert.ok(c.tools.some(t=>t.name==='read_note'));
  };
  check(await send({name:'Fictional failed then restored',text:JSON.stringify(rows)}));
  const scoped=rows.map((rpc,i)=>JSON.stringify({...rpc,_meta:{server:'SYNTHETIC_CATALOG',dir:i%2===0?'send':'recv',ts:'2027-01-01T00:00:00.000Z'}})).join('\n');
  const r=await send({format:'mcporter',name:'Fictional failed then restored',text:scoped});assert.equal(r.captures.length,1);check(r.captures[0]);
  assert.doesNotMatch(JSON.stringify(r),/schemaEvidence|SYNTHETIC_CATALOG/);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
