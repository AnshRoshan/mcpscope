import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,parseRecordedScope,inspectResults,inspectTools} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
const tool=(name:string)=>({name,inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type:'integer'}},required:['value']}});
const records=(declared:string,called:string,value:unknown)=>[
 {jsonrpc:'2.0',id:1,method:'tools/list'},
 {jsonrpc:'2.0',id:1,result:{tools:[tool(declared)]}},
 {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:called}},
 {jsonrpc:'2.0',id:2,result:{structuredContent:{value}}},
];
const generic=(rows:unknown[])=>parseCapture(JSON.stringify(rows));
const recorded=(rows:object[])=>parseRecordedScope(normalizeMcporterRecording(rows.map((row,index)=>JSON.stringify({...row,_meta:{dir:index%2?'recv':'send',server:'fixture-server',ts:'2026-05-16T12:00:00.000Z'}})).join('\n')).scopes[0]);
function assertSkipped(cap:ReturnType<typeof parseCapture>){
 const issues=inspectResults(cap.frames,cap.tools);assert.equal(issues.length,1);assert.equal(issues[0].ordinal,1);assert.equal(issues[0].path,'/result');assert.match(issues[0].message,/validation skipped.*masked tool name/i);assert.doesNotMatch(issues[0].message,/must be integer/);
}
test('different generic names that redact to the same marker cannot borrow another tool schema',()=>{
 const cap=generic(records('sk-SYNTHETIC_NAME_A_1234','sk-SYNTHETIC_NAME_B_1234','not-an-integer'));
 assert.equal(cap.tools[0].name,'[REDACTED]');assert.equal(cap.frames[1].toolName,'[REDACTED]');assertSkipped(cap);
});
test('recorded names with embedded redaction markers also cannot borrow a schema',()=>{
 const cap=recorded(records('fixture_sk-SYNTHETIC_NAME_A_1234','fixture_sk-SYNTHETIC_NAME_B_1234','not-an-integer'));
 assert.equal(cap.tools[0].name,'fixture_[REDACTED]');assert.equal(cap.frames[1].toolName,'fixture_[REDACTED]');assertSkipped(cap);
});
test('literal placeholder identity is conservatively skipped even when both labels appear equal',()=>{
 for(const name of ['[REDACTED]','prefix_[REDACTED]_suffix']){
  assertSkipped(generic(records(name,name,42)));assertSkipped(recorded(records(name,name,42)));
 }
});
test('masked calls without an observed matching label report unavailable attribution rather than pass silently',()=>{
 assertSkipped(generic(records('ordinary','sk-SYNTHETIC_NAME_A_1234',42)));
});
test('ordinary tool names retain success and real schema violations in both import modes',()=>{
 for(const parse of [generic,recorded]){
  const ok=parse(records('ordinary','ordinary',42));assert.deepEqual(inspectResults(ok.frames,ok.tools),[]);assert.deepEqual(inspectTools(ok.tools).violations,[]);
  const bad=parse(records('ordinary','ordinary','not-an-integer'));const issues=inspectResults(bad.frames,bad.tools);assert.equal(issues.length,1);assert.match(issues[0].message,/must be integer/);assert.equal(issues[0].path,'/result/structuredContent/value');
  const absent=parse(records('ordinary','different',42));assert.deepEqual(inspectResults(absent.frames,absent.tools),[]);
 }
});

test('literal masked-key name markers cannot confer output schema identity',()=>{
 for(const name of ['[REDACTED KEY]','[REDACTED KEY 2]','prefix_[REDACTED KEY 3]_suffix']){
  assertSkipped(generic(records(name,name,'bad')));
  assertSkipped(recorded(records(name,name,'bad')));
 }
});
