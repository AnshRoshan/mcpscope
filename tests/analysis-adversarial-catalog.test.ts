import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,parseRecordedScope,inspectInputs,inspectResults} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';

const tool=(name:string,type='integer')=>({name,inputSchema:{type:'object',properties:{count:{type}},required:['count']},outputSchema:{type:'object',properties:{value:{type}},required:['value']}});
const list=(id:number,cursor?:unknown)=>({jsonrpc:'2.0',id,method:'tools/list',...(cursor===undefined?{}:{params:{cursor}})});
const call=(id:number,name:string,count:unknown)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:{count}}});
const res=(id:number,result:unknown)=>({jsonrpc:'2.0',id,result});
const reply=(id:number,value:unknown)=>res(id,{structuredContent:{value}});
const catalog=(id:number,tools:unknown[],nextCursor?:unknown)=>res(id,{tools,...(nextCursor===undefined?{}:{nextCursor})});
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};
const parse=(rows:unknown[])=>parseCapture(JSON.stringify(rows));
const reviews=(cap:ReturnType<typeof parseCapture>)=>inspectInputs(cap.frames,cap.tools,cap.schemaEvidence);
const outputs=(cap:ReturnType<typeof parseCapture>)=>inspectResults(cap.frames,cap.tools,cap.schemaEvidence);
const status=(cap:ReturnType<typeof parseCapture>)=>reviews(cap).map(r=>[r.ordinal,r.status,r.reason]);
const ts='2027-01-01T00:00:00.000Z';
const row=(server:string,dir:'send'|'recv'|'lifecycle',rpc:object)=>({...rpc,_meta:{server,dir,ts}});
const scopes=(rows:unknown[])=>normalizeMcporterRecording(rows.map(r=>JSON.stringify(r)).join('\n')).scopes;

test('paginated catalog observes each definition only when received; continued pages neither clear nor deduplicate unrelated observations',()=>{
 const a=tool('read_a'),b=tool('read_b');
 const cap=parse([
  list(1),catalog(1,[a],'fictional-page'),
  call(2,'read_b','future'),reply(2,'future'),
  list(3,'fictional-page'),catalog(3,[b]),
  call(4,'read_a',1),reply(4,1),
  call(5,'read_b',1),reply(5,1),
  list(6,'fictional-another-page'),catalog(6,[tool('read_a','string')]),
  call(7,'read_a',1),reply(7,1)
 ]);
 assert.equal(cap.surfaceCoverage,'pagination-observed');assert.equal(cap.tools.length,3);
 assert.deepEqual(status(cap),[[1,'skipped','schema-unobserved'],[3,'valid','conforms'],[4,'valid','conforms'],[6,'skipped','schema-ambiguous']]);
 assert.deepEqual(outputs(cap).map(x=>[x.ordinal,x.reason]),[[1,'catalog-unobserved'],[6,'catalog-ambiguous']]);
 assert.ok(cap.frames.every(f=>f.status==='ok'));
});
test('failed tool-list responses cannot establish schemas or erase a prior valid observation',()=>{
 const a=tool('read_a'),b=tool('read_b');
 const cap=parse([
  list(1),res(1,{isError:true,tools:[b]}),
  call(2,'read_b',1),reply(2,1),
  list(3),catalog(3,[a]),
  list(4),res(4,{isError:true,tools:[b]}),
  call(5,'read_b','bad'),reply(5,'bad'),
  call(6,'read_a','bad'),reply(6,'bad')
 ]);
 assert.equal(cap.tools.length,1);assert.equal(cap.tools[0].name,'read_a');
 assert.deepEqual(cap.frames.map(f=>f.status),['tool error','ok','ok','tool error','ok','ok']);
 assert.deepEqual(status(cap),[[1,'skipped','schema-unobserved'],[4,'skipped','schema-unobserved'],[5,'invalid','schema-violation']]);
 assert.deepEqual(outputs(cap).map(x=>[x.ordinal,x.reason]),[[5,undefined]]);
 const absent=parse([list(1),res(1,{isError:true,tools:[b]})]);assert.equal(absent.surfaceObserved,false);assert.equal(absent.tools.length,0);
 for(const standalone of [{result:{isError:true,tools:[a]}},{tools:[a],isError:true},res(42,{isError:true,tools:[a]})]){
  const c=parse([call(1,'read_a',1),reply(1,1),standalone]);assert.equal(c.surfaceObserved,false);assert.deepEqual(status(c),[[0,'skipped','schema-unobserved']]);
 }
});
test('complete matched initial list omitting a definition invalidates current association, not historical aggregate surface',()=>{
 const a=tool('read_a');
 for(const later of [[],[tool('read_b')]]){
  const cap=parse([list(1),catalog(1,[a]),call(2,'read_a','bad'),reply(2,'bad'),
   list(3),catalog(3,later),call(4,'read_a','bad'),reply(4,'bad'),
   list(5),catalog(5,[a]),call(6,'read_a','bad'),reply(6,'bad')]);
  assert.ok(cap.tools.some(t=>t.name==='read_a'));assert.equal(cap.surfaceObserved,true);
  assert.deepEqual(status(cap),[[1,'invalid','schema-violation'],[3,'skipped','schema-unobserved'],[5,'invalid','schema-violation']]);
  assert.deepEqual(outputs(cap).map(x=>[x.ordinal,x.reason]),[[1,undefined],[3,'catalog-unobserved'],[5,undefined]]);
 }
});
test('standalone, orphan, continuation, null cursor metadata, malformed and failed list evidence never clears prior names',()=>{
 const a=tool('read_a');
 const alternatives:unknown[][]=[
  [{tools:[]}],
  [catalog(42,[])],
  [list(2,'fictional-cursor'),catalog(2,[])],
  [list(2),catalog(2,[],'fictional-cursor')],
  [list(2,null),catalog(2,[])],
  [list(2),catalog(2,[],null)],
  [{jsonrpc:'2.0',id:2,method:'tools/list',params:[]},catalog(2,[])],
  [list(2),catalog(2,[{}])],
  [list(2),{jsonrpc:'2.0',id:2,error:{code:-32603,message:'fictional'}}],
  [list(2),res(2,{tools:[],isError:true})],
 ];
 for(const variant of alternatives){
  const cap=parse([list(1),catalog(1,[a]),...variant,call(3,'read_a','bad'),reply(3,'bad')]);
  const review=reviews(cap).at(-1);assert.equal(review?.status,'invalid',JSON.stringify(variant));
  assert.equal(outputs(cap).at(-1)?.reason,undefined);
 }
});
test('generic multiplexing keeps duplicate outstanding IDs ambiguous without inventing reply attribution or losing request review',()=>{
 const cap=parse([list(1),catalog(1,[tool('read_a')]),
  call(2,'read_a','bad'),call(2,'read_a',1),reply(2,1),
  call(3,'read_a',1),{jsonrpc:'2.0',id:3,error:{code:-32603,message:'fictional'}},
  call(4,'read_a',1),
  {jsonrpc:'2.0',method:'tools/call',params:{name:'read_a',arguments:{count:'bad'}}}
 ]);
 assert.deepEqual(cap.frames.map(f=>f.status),['ok','ambiguous','ambiguous','error','pending','notification']);
 assert.deepEqual(status(cap),[[1,'invalid','schema-violation'],[2,'valid','conforms'],[3,'valid','conforms'],[4,'valid','conforms']]);
 assert.deepEqual(outputs(cap),[]);
});
test('malformed or request-shaped list-change records cannot invalidate a catalog; real notification does',()=>{
 const cap=parse([list(1),catalog(1,[tool('read_a')]),
  {...changed,id:2},{...changed,params:null},{...changed,result:{}},
  call(3,'read_a','bad'),reply(3,'bad'),
  changed,call(4,'read_a','bad'),reply(4,'bad')]);
 assert.deepEqual(status(cap),[[2,'invalid','schema-violation'],[4,'skipped','schema-unobserved']]);
 assert.deepEqual(outputs(cap).map(x=>[x.ordinal,x.reason]),[[2,undefined],[4,'catalog-unobserved']]);
 assert.equal(cap.anomalies.length,2);
 assert.throws(()=>parseCapture('{"jsonrpc":"2.0"\ninvalid'),/Invalid JSON/);
 assert.throws(()=>normalizeMcporterRecording(JSON.stringify({_meta:{server:'fictional',dir:'send',ts},jsonrpc:'2.0',method:'tools/call',id:{}})),/invalid request id/);
});
test('recorded same IDs and catalog names remain scoped across opposing initiator and serving change direction',()=>{
 const masked='sk-SYNTHETIC_PRIVATE_NAME_123456',other='sk-SYNTHETIC_OTHER_NAME_123456';
 const recorded=scopes([
  row('fictional-a','send',list(1)),row('fictional-a','recv',catalog(1,[tool('shared'),tool(masked)])),
  row('fictional-a','recv',list(1)),row('fictional-a','send',catalog(1,[tool('shared','string')])),
  row('fictional-b','send',list(1)),row('fictional-b','recv',catalog(1,[tool('shared','string')])),
  row('fictional-a','send',call(2,'shared',9)),row('fictional-a','recv',call(2,'shared','yes')),
  row('fictional-a','recv',changed),row('fictional-a','recv',reply(2,9)),row('fictional-a','send',reply(2,'yes')),
  row('fictional-b','send',call(2,'shared','yes')),row('fictional-b','recv',reply(2,'yes')),
  row('fictional-a','send',list(3)),row('fictional-a','recv',res(3,{isError:true,tools:[tool('shared','string')]})),
  row('fictional-a','send',call(4,'shared','bad')),row('fictional-a','recv',reply(4,'bad')),
  row('fictional-a','send',list(5)),row('fictional-a','recv',catalog(5,[tool('shared'),tool(masked)])),
  row('fictional-a','send',call(6,other,1)),row('fictional-a','recv',reply(6,1)),
  row('fictional-a','send',call(7,'shared',9)),row('fictional-a','recv',reply(7,9))
 ]);
 const parsed=Object.fromEntries(recorded.map(s=>[s.server+'/'+s.initiator,parseRecordedScope(s)]));
 const a=parsed['server-1/send'];assert.deepEqual(status(a),[[1,'valid','conforms'],[3,'skipped','schema-unobserved'],[5,'skipped','masked-evidence'],[6,'valid','conforms']]);
 assert.equal(a.tools.length,2);assert.equal(a.frames[2].status,'tool error');
 assert.deepEqual(outputs(a).map(x=>[x.ordinal,x.reason]),[[1,'catalog-changed'],[3,'catalog-unobserved'],[5,undefined]]);
 assert.deepEqual(status(parsed['server-1/recv']),[[1,'valid','conforms']]);
 assert.deepEqual(status(parsed['server-2/send']),[[1,'valid','conforms']]);
 assert.deepEqual(outputs(parsed['server-1/recv']),[]);assert.deepEqual(outputs(parsed['server-2/send']),[]);
 assert.doesNotMatch(JSON.stringify(parsed),/SYNTHETIC_PRIVATE_NAME|SYNTHETIC_OTHER_NAME|fictional-[ab]/);
});
