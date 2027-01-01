import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
const startTs='2026-05-16T12:00:00.000Z',endTs='2026-05-16T12:00:00.100Z';
const row=(server,dir,rpc,ts=startTs)=>({...rpc,_meta:{server,dir,ts,privateRecorderField:'SYNTHETIC_PRIVATE_META'}});
const list=id=>({jsonrpc:'2.0',id,method:'tools/list'});
const result=(id,body)=>({jsonrpc:'2.0',id,result:body});
const call=id=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture',arguments:{authorization:'Bearer SYNTHETIC_AUTH_TOKEN_123'}}});
const tool=type=>({name:'fixture',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type}},required:['value']}});
const ndjson=rows=>rows.map(x=>JSON.stringify(x)).join('\n');
test('loopback explicit MCPorter import preserves scope isolation, observed timestamps, bounded output and legacy behavior',{timeout:60000},async()=>{
 const app=await start(0);const base='http://127.0.0.1:'+app.address().port;
 const send=(value,origin=base)=>fetch(base+'/api/capture',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(value)});
 try{
  const a='SYNTHETIC_RAW_SERVER_A',b='SYNTHETIC_RAW_SERVER_B';
  const text=ndjson([row(a,'lifecycle',{method:'$transport/start',event:'PRIVATE_LIFECYCLE_PAYLOAD'}),row(a,'send',list(1)),row(b,'send',list(1)),row(a,'recv',list(1)),row(a,'recv',result(1,{tools:[tool('integer')]}),endTs),row(b,'recv',result(1,{tools:[tool('string')]}),endTs),row(a,'send',result(1,{tools:[]}),endTs),row(a,'send',call(2)),row(b,'send',call(2)),row(a,'recv',result(2,{structuredContent:{value:1}}),endTs),row(b,'recv',result(2,{structuredContent:{value:'ok'}}),endTs),row(a,'send',list(3)),row(a,'lifecycle',{method:'$transport/close'}),row(a,'recv',result(3,{tools:[]}),endTs)]);
  const r=await send({format:'mcporter',name:'Fixture',text});assert.equal(r.status,200);const out=await r.json();assert.equal(out.kind,'mcporter-scopes');assert.equal(out.captures.length,3);
  const [first,second,reverse]=out.captures;assert.deepEqual(first.provenance,{format:'mcporter',server:'server-1',initiator:'send',sessionContinuity:'unknown',lifecycleCount:2});assert.deepEqual(second.provenance,{format:'mcporter',server:'server-2',initiator:'send',sessionContinuity:'unknown',lifecycleCount:0});assert.equal(reverse.provenance.initiator,'recv');assert.equal(reverse.provenance.lifecycleCount,2);assert.equal(reverse.surfaceObserved,true);assert.deepEqual(reverse.tools,[]);
  assert.deepEqual(first.frames.map(f=>f.status),['ok','ok','ambiguous']);assert.deepEqual(first.frames.map(f=>f.durationMs),[100,100,null]);assert.equal(first.tools.length,1);assert.equal(second.tools.length,1);assert.deepEqual(first.resultIssues,[]);assert.deepEqual(second.resultIssues,[]);
  const recursive=JSON.stringify(out);for(const secret of [a,b,'SYNTHETIC_AUTH_TOKEN_123','PRIVATE_LIFECYCLE_PAYLOAD','SYNTHETIC_PRIVATE_META','server-1:send:id-'])assert.ok(!recursive.includes(secret));assert.ok(!Object.hasOwn(first.frames[0].request,'_meta'));assert.equal(first.frames[0].request.id,1);
  for(const body of [{format:'garbage',name:'Fixture',text},{format:'mcporter',name:'Fixture',text:ndjson([row(a,'send',list(1)),result(1,{tools:[]})])},{format:'mcporter',name:'Fixture',text:ndjson([row(a,'lifecycle',{method:'$transport/close'})])},{format:'mcporter',name:'Fixture',text:ndjson(Array.from({length:11},(_,i)=>row('server'+i,'send',list(1))))}]){const bad=await send(body);assert.equal(bad.status,400);assert.ok(!(await bad.text()).includes(a));}
  // Aggregate limits apply even when every individual scope stays under its own limit.
  const manyTools=Array.from({length:501},(_,i)=>({name:'fixture_'+i,inputSchema:{type:'object'}}));
  const tooManyTools=ndjson([row(a,'send',list(1)),row(a,'recv',result(1,{tools:manyTools})),row(b,'send',list(1)),row(b,'recv',result(1,{tools:manyTools.slice(0,500)}))]);
  assert.equal((await send({format:'mcporter',name:'Fixture',text:tooManyTools})).status,400);
  const padded=Array.from({length:50},(_,i)=>({name:'fixture_'+i,inputSchema:{type:'object'},fixturePadding:Array(340).fill(0)}));
  const tooMuchRetained=ndjson([row(a,'send',list(1)),row(a,'recv',result(1,{tools:padded})),row(b,'send',list(1)),row(b,'recv',result(1,{tools:padded}))]);
  assert.equal((await send({format:'mcporter',name:'Fixture',text:tooMuchRetained})).status,400);
  const nullIdError=ndjson([row(a,'recv',{jsonrpc:'2.0',id:null,error:{code:-32700,message:'fixture error'}})]);
  assert.equal((await send({format:'mcporter',name:'Fixture',text:nullIdError})).status,400);
  assert.equal((await send({format:'mcporter',name:'Fixture',text},'https://external.invalid')).status,403);
  const legacy=await send({name:'Legacy',text:JSON.stringify({tools:[]})});assert.equal(legacy.status,200);const old=await legacy.json();assert.equal(old.name,'Legacy');assert.equal(old.surfaceObserved,true);assert.ok(!('kind' in old));assert.ok(!('captures' in old));assert.ok(!('provenance' in old));
 }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});
