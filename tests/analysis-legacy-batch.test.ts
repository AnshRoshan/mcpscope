import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,inspectInputs,inspectResults,inspectTools} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
const list=(id:number)=>({jsonrpc:'2.0',id,method:'tools/list'});
const ping=(id:number)=>({jsonrpc:'2.0',id,method:'ping'});
const call=(id:number|string,count:unknown,name='fixture')=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:{count}}});
const result=(id:number|string,result:unknown)=>({jsonrpc:'2.0',id,result});
const tool=(name='fixture',type='integer')=>({name,inputSchema:{type:'object',properties:{count:{type}},required:['count']},outputSchema:{type:'object',properties:{count:{type}},required:['count']}});
const cat=(id:number,...tools:unknown[])=>result(id,{tools});
const reply=(id:number|string,count:unknown)=>result(id,{structuredContent:{count}});
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};
const parse=(rows:unknown)=>parseCapture(JSON.stringify(rows));
const inputs=(c:ReturnType<typeof parseCapture>)=>inspectInputs(c.frames,c.tools,c.schemaEvidence);
const outputs=(c:ReturnType<typeof parseCapture>)=>inspectResults(c.frames,c.tools,c.schemaEvidence);

test('historic nested JSON and NDJSON batch arrays produce recorded RPC frames, not bogus tool definitions',()=>{
 const rows=[[list(1),ping(2)],[result(2,{}),cat(1,tool())]];
 for(const text of [JSON.stringify(rows),rows.map(x=>JSON.stringify(x)).join('\n')]){
  const c=parseCapture(text);
  assert.deepEqual(c.frames.map(f=>[f.method,f.status]),[['tools/list','ok'],['ping','ok']]);
  assert.deepEqual(c.tools,[tool()]);assert.equal(c.surfaceObserved,true);assert.deepEqual(inspectTools(c.tools).violations,[]);
  assert.deepEqual(c.anomalies,[]);
 }
});
test('wrapped batches preserve observation timestamps, typed IDs and independent schema review',()=>{
 const c=parse([{tools:[tool()]},{timestamp:'2027-01-01T00:00:00.000Z',message:[call(7,1),call('7','bad')]},{timestamp:'2027-01-01T00:00:00.020Z',payload:[reply('7','bad'),reply(7,1)]}]);
 assert.deepEqual(c.frames.map(f=>[(f.request as {id:unknown}).id,f.status,f.durationMs]),[[7,'ok',20],['7','ok',20]]);
 assert.deepEqual(inputs(c).map(x=>[x.ordinal,x.status]),[[0,'valid'],[1,'invalid']]);
 assert.equal(outputs(c).length,1);assert.equal(outputs(c)[0].ordinal,1);assert.equal(outputs(c)[0].reason,undefined);
});
test('ambiguous nested/mixed/bare arrays cannot become a catalog and flat input remains compatible',()=>{
 for(const rows of [[[]],[[[ping(1)]]],[[ping(1),result(1,{})]],[[ping(1),tool()]],[[ping(1),{}]],[[1,2]],{message:[tool()]}]){
  assert.throws(()=>parse(rows),/batch/i,JSON.stringify(rows));
 }
 assert.equal(parse([]).surfaceObserved,true);
 assert.deepEqual(parse([tool()]).tools,[tool()]);
 assert.deepEqual(parse([[tool()]]).tools,[tool()]);
 assert.equal(parse([ping(1),result(1,{})]).frames[0].status,'ok');
 assert.throws(()=>normalizeMcporterRecording(JSON.stringify([ping(1),ping(2)])),/metadata|envelope/i);
});
test('duplicate response IDs within a batch cannot establish one successful request or tool catalog',()=>{
 const c=parse([[list(1),ping(2)],[cat(1,tool()),cat(1,tool('different')),result(2,{})]]);
 assert.deepEqual(c.frames.map(f=>f.status),['ambiguous','ok']);assert.equal(c.frames[0].response,null);
 assert.equal(c.surfaceObserved,false);assert.deepEqual(c.tools,[]);
 assert.match(c.anomalies.join(' '),/duplicate IDs/);
 const requestDup=parse([[call(7,1),call(7,2)],[reply(7,1)]]);
 assert.deepEqual(requestDup.frames.map(f=>f.status),['ambiguous','ambiguous']);
});
test('same-batch list-change marker invalidates sibling call and concurrent list evidence regardless of array order',()=>{
 for(const batch of [[call(1,1),list(2),changed],[changed,list(2),call(1,1)]]){
  const c=parse([{tools:[tool()]},batch,[reply(1,1),cat(2,tool())],call(3,1),reply(3,1)]);
  assert.ok(inputs(c).every(x=>x.reason==='schema-unobserved'),JSON.stringify(inputs(c)));
  assert.ok(outputs(c).every(x=>x.reason==='catalog-unobserved'));
  assert.equal(c.tools.length,1);
 }
});
test('multiple catalog observations in one response batch are historical, not current ordered schemas',()=>{
 for(const batch of [[cat(1,tool()),cat(2,tool('different'))],[cat(2,tool('different')),cat(1,tool())]]){
  const c=parse([[list(1),list(2)],batch,call(3,1),reply(3,1)]);
  assert.equal(c.tools.length,2);assert.equal(c.surfaceObserved,true);
  assert.equal(inputs(c)[0].reason,'schema-unobserved');
  assert.equal(outputs(c)[0].reason,'catalog-unobserved');
  assert.match(c.anomalies.join(' '),/current schema order is unavailable/);
 }
});
test('catalog and tool responses observed together do not claim result-time order; future call may use unique observed schema',()=>{
 for(const batch of [[reply(1,1),cat(2,tool())],[cat(2,tool()),reply(1,1)]]){
  const c=parse([{tools:[tool()]},[call(1,1),list(2)],batch,call(3,1),reply(3,1)]);
  const reviews=inputs(c);assert.ok(reviews.every(x=>x.status==='valid'));
  const notes=outputs(c);assert.equal(notes.length,1);assert.equal(notes[0].reason,'catalog-changed');assert.equal(notes[0].ordinal,0);
 }
});
test('tuple expansion preserves exact 1,000-message bound, rejects 1,001 even with fewer outer records',()=>{
 const records=Array.from({length:1000},(_,i)=>ping(i));
 assert.equal(parse([records]).frames.length,1000);
 assert.throws(()=>parse([records,ping(1000)]),/1,000 messages after expanding/);
 assert.throws(()=>parse([records.concat(ping(1000))]),/1,000 messages after expanding/);
});
