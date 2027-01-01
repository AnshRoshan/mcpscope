import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectResults,parseCapture,parseRecordedScope} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
const tool=(type:string)=>({name:'read_note',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type}},required:['value']}});
const list=(id:number)=>({jsonrpc:'2.0',id,method:'tools/list'});
const call=(id:number)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'read_note'}});
const result=(id:number,result:unknown)=>({jsonrpc:'2.0',id,result});
const catalog=(id:number,type:string)=>result(id,{tools:[tool(type)]});
const reply=(id:number,value:unknown)=>result(id,{structuredContent:{value}});
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};
const parse=(rows:unknown[])=>parseCapture(JSON.stringify(rows));
const issues=(cap:ReturnType<typeof parseCapture>)=>inspectResults(cap.frames,cap.tools,cap.schemaEvidence);

test('later catalog cannot create a historical schema mismatch, including a list-change notification',()=>{
 const cap=parse([call(1),reply(1,'historical'),changed,list(2),catalog(2,'integer'),call(3),reply(3,'bad')]);
 assert.deepEqual(cap.frames.map(f=>f.status),['ok','notification','ok','ok']);
 assert.deepEqual(cap.schemaEvidence,[{kind:'unobserved'},null,null,{kind:'observed',toolIndex:0}]);
 const checks=issues(cap);assert.equal(checks.length,2);
 assert.equal(checks[0].ordinal,0);assert.match(checks[0].message,/no prior catalog definition/);
 assert.equal(checks[0].path,'/result');assert.equal(checks[0].reason,'catalog-unobserved');
 assert.equal(checks[1].ordinal,3);assert.equal(checks[1].path,'/result/structuredContent/value');assert.equal(checks[1].reason,undefined);assert.match(checks[1].message,/must be integer/);
});
test('historical calls use preceding definitions; change invalidates old schema; fresh list restores attribution',()=>{
 const cap=parse([list(1),catalog(1,'string'),call(2),reply(2,42),changed,call(3),reply(3,42),list(4),catalog(4,'integer'),call(5),reply(5,42)]);
 assert.equal(cap.tools.length,2,'aggregate surface retains both observations');
 assert.deepEqual(cap.schemaEvidence,[null,{kind:'observed',toolIndex:0},null,{kind:'unobserved'},null,{kind:'observed',toolIndex:1}]);
 const checks=issues(cap);assert.equal(checks.length,2);
 assert.equal(checks[0].ordinal,1);assert.match(checks[0].message,/must be string/);
 assert.equal(checks[1].ordinal,3);assert.match(checks[1].message,/no prior catalog/);
 assert.equal(cap.frames.filter(f=>f.method==='tools/call').every(f=>f.status==='ok'),true);
});
test('same repeated catalog after boundary re-establishes attribution without duplicating definitions',()=>{
 const cap=parse([list(1),catalog(1,'integer'),changed,list(2),catalog(2,'integer'),call(3),reply(3,'bad')]);
 assert.equal(cap.tools.length,1);assert.deepEqual(cap.schemaEvidence[3],{kind:'observed',toolIndex:0});
 assert.match(issues(cap)[0].message,/must be integer/);
});
test('a notification crossing an outstanding call or list cannot establish output validity',()=>{
 const cap=parse([list(1),catalog(1,'integer'),call(2),list(3),changed,reply(2,'bad'),catalog(3,'string'),call(4),reply(4,42)]);
 assert.deepEqual(cap.schemaEvidence[1],{kind:'observed',toolIndex:0,crossedBoundary:true});
 assert.deepEqual(cap.schemaEvidence[4],{kind:'unobserved'});
 assert.equal(cap.frames[1].status,'ok');assert.equal(cap.frames[2].status,'ok');assert.equal(cap.tools.length,2);
 const checks=issues(cap);assert.equal(checks.length,2);assert.match(checks[0].message,/catalog changed during/);assert.match(checks[1].message,/no prior catalog/);assert.deepEqual(checks.map(x=>x.reason),['catalog-changed','catalog-unobserved']);
});
test('distinct preceding definitions remain ambiguous without a trustworthy revision boundary',()=>{
 const cap=parse([list(1),catalog(1,'string'),list(2),catalog(2,'integer'),call(3),reply(3,42)]);
 assert.deepEqual(cap.schemaEvidence[2],{kind:'ambiguous'});
 assert.match(issues(cap)[0].message,/multiple prior observed definitions/);assert.equal(issues(cap)[0].reason,'catalog-ambiguous');
});
const ts='2027-01-01T00:00:00.000Z';
const row=(server:string,dir:'send'|'recv'|'lifecycle',rpc:unknown)=>({...rpc as object,_meta:{server,dir,ts}});
const scopes=(rows:unknown[])=>normalizeMcporterRecording(rows.map(r=>JSON.stringify(r)).join('\n')).scopes;
test('MCPorter serving-side notification affects only corresponding server and opposite initiator scope',()=>{
 const recorded=scopes([
 row('fictional-a','send',list(1)),row('fictional-a','recv',catalog(1,'integer')),
 row('fictional-b','send',list(1)),row('fictional-b','recv',catalog(1,'integer')),
 row('fictional-a','recv',list(1)),row('fictional-a','send',catalog(1,'integer')),
 row('fictional-a','send',call(2)),row('fictional-a','recv',changed),row('fictional-a','recv',reply(2,'bad')),
 row('fictional-b','send',call(2)),row('fictional-b','recv',reply(2,'bad')),
 row('fictional-a','recv',call(2)),row('fictional-a','send',reply(2,'bad')),
 row('fictional-a','send',call(3)),row('fictional-a','recv',reply(3,'bad')),
 row('fictional-a','send',list(4)),row('fictional-a','recv',catalog(4,'integer')),row('fictional-a','send',call(5)),row('fictional-a','recv',reply(5,'bad'))
 ]);
 const parsed=Object.fromEntries(recorded.map(s=>[s.server+'/'+s.initiator,parseRecordedScope(s)]));
 const a=parsed['server-1/send'];const aIssues=issues(a);
 assert.equal(aIssues.length,3);assert.match(aIssues[0].message,/catalog changed during/);assert.match(aIssues[1].message,/no prior catalog/);assert.match(aIssues[2].message,/must be integer/);
 assert.deepEqual(a.schemaEvidence,[null,{kind:'observed',toolIndex:0,crossedBoundary:true},{kind:'unobserved'},null,{kind:'observed',toolIndex:0}]);
 for(const scope of ['server-2/send','server-1/recv'])assert.match(issues(parsed[scope])[0].message,/must be integer/);
});
test('MCPorter lifecycle invalidates prior schema even without an outstanding request',()=>{
 const [scope]=scopes([row('fictional-a','send',list(1)),row('fictional-a','recv',catalog(1,'integer')),row('fictional-a','lifecycle',{method:'$transport/close'}),row('fictional-a','send',call(2)),row('fictional-a','recv',reply(2,'bad'))]);
 const cap=parseRecordedScope(scope);
 assert.equal(cap.frames[1].status,'ok');assert.deepEqual(cap.schemaEvidence[1],{kind:'unobserved'});
 assert.match(issues(cap)[0].message,/no prior catalog/);
});
test('distinct catalog definitions during an outstanding call prevent a historical output claim',()=>{
 const cap=parse([list(1),catalog(1,'integer'),call(2),list(3),catalog(3,'string'),reply(2,'bad')]);
 assert.deepEqual(cap.schemaEvidence[1],{kind:'observed',toolIndex:0,crossedBoundary:true});
 assert.equal(cap.frames[1].status,'ok');
 assert.match(issues(cap)[0].message,/catalog changed during/);
});
