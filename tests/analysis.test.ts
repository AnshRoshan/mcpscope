import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapture, inspectTools, inspectResults, redact, compareSurfaces } from '../src/lib/analysis';

test('pairs calls and extracts a tools surface from JSONL', () => {
  const capture = parseCapture('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"search","inputSchema":{"type":"object"}}]}}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search"}}\n{"jsonrpc":"2.0","id":2,"result":{"content":[]}}');
  assert.equal(capture.frames.length, 2);
  assert.equal(capture.frames[1].toolName, 'search');
  assert.equal(capture.tools.length, 1);
});
test('standalone tools/list response yields a surface without a matching request', () => {
 const capture=parseCapture('{"jsonrpc":"2.0","id":7,"result":{"tools":[{"name":"read","inputSchema":{"type":"object"}}]}}');
 assert.equal(capture.tools.length,1);
 assert.equal(capture.anomalies.length,1);
});
test('invalid schema is reported but missing optional description is not', () => {
  assert.equal(inspectTools([{name:'ok',inputSchema:{type:'object'}}]).violations.length, 0);
  assert.ok(inspectTools([{name:'bad',inputSchema:{type:'impossible'}}]).violations.length > 0);
});
test('structured tool results are checked against declared output schema',()=>{
 const parsed=parseCapture('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read"}}\n{"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"count":"wrong"}}}');
 const issues=inspectResults(parsed.frames,[{name:'read',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'number'}},required:['count']}}]);
 assert.equal(issues.length,1);
 assert.match(issues[0].path,/count/);
});
test('redacts nested credentials and detects added required fields', () => {
  assert.ok(JSON.stringify(redact({authorization:'Bearer SYNTHETIC_TEST_ONLY'})).includes('[REDACTED]'));
  const a = [{name:'search',inputSchema:{type:'object',properties:{q:{type:'string'}}}}];
  const b = [{name:'search',inputSchema:{type:'object',properties:{q:{type:'string'},limit:{type:'number'}},required:['limit']}}];
  assert.ok(compareSurfaces(a,b).some(x => x.breaking));
});

const token=['gho','SYNTHETIC_FIELD_NAME_123456789'].join('_');
const basic='Basic '+Buffer.from('fixture:SYNTHETIC_BASIC_ONLY').toString('base64');
const url=['https://fixture','SYNTHETIC_URL_ONLY','fixture.invalid'].join(':').replace(':fixture.invalid','@fixture.invalid');
test('known credential forms and token-like map keys cannot survive retained capture data',()=>{
 const input={headers:[['Authorization',basic]],diagnostic:{url},cache:{[token]:'ordinary'},nested:[{name:'Authorization',value:basic}]};
 const output=JSON.stringify(redact(input));
 for(const canary of [token,basic,'SYNTHETIC_URL_ONLY'])assert.ok(!output.includes(canary),'known credential form escaped masking');
});
test('invalid response bodies never fabricate successful calls',()=>{
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'lookup'}},
  {jsonrpc:'2.0',id:1},
  {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'lookup'}},
  {jsonrpc:'2.0',id:2,result:{},error:{code:-1,message:'fictional'}},
  {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'lookup'}},
  {jsonrpc:'2.0',id:3,error:null}
 ]));
 assert.ok(parsed.frames.every(f=>f.status!=='ok'));
 assert.ok(parsed.anomalies.length>=3);
});
test('repeated outstanding IDs are ambiguous rather than attributed to the first request',()=>{
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'first'}},
  {jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'second'}},
  {jsonrpc:'2.0',id:7,result:{structuredContent:{count:1}}}
 ]));
 assert.ok(parsed.frames.every(f=>f.status!=='ok'&&f.response===null));
 assert.ok(parsed.anomalies.length>0);
});

test('recognized token keys cannot overwrite unrelated literal keys; normal prose remains intact',()=>{
 const t1=['gho','SYNTHETIC_KEY_ALPHA_123456789'].join('_');
 const t2=['github','pat','SYNTHETIC_KEY_BETA_123456789'].join('_');
 const input={'[REDACTED KEY]':'ordinary-one','[REDACTED KEY 2]':'ordinary-two',[t1]:'private-one',[t2]:'private-two',label:'Basic troubleshooting'};
 const masked=redact(input) as Record<string,unknown>;
 assert.equal(Object.keys(masked).length,Object.keys(input).length);
 assert.equal(masked['[REDACTED KEY]'],'ordinary-one');
 assert.equal(masked['[REDACTED KEY 2]'],'ordinary-two');
 assert.equal(masked.label,'Basic troubleshooting');
 assert.ok(!JSON.stringify(masked).includes(t1));
 assert.ok(!JSON.stringify(masked).includes(t2));
 assert.deepEqual(redact(masked),masked,'masking must be idempotent');
});
test('recognized credentials are absent from complete retained JSON-RPC capture',()=>{
 const credentialKey=['gho','SYNTHETIC_CAPTURE_MAP_KEY_123456789'].join('_');
 const auth='Basic '+Buffer.from('fixture:SYNTHETIC_NESTED_HEADER').toString('base64');
 const url='postgresql://fixture:'+ 'SYNTHETIC_DATABASE_USERINFO' +'@fixture.invalid/database';
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture',arguments:{headers:[['Authorization',auth]],cache:{[credentialKey]:'not exported'},url}}},
  {jsonrpc:'2.0',id:1,result:{structuredContent:{header:{name:'Authorization',value:'SYNTHETIC_PLAIN_VALUE'}}}}
 ]));
 const output=JSON.stringify(parsed);
 for(const canary of [credentialKey,auth,'SYNTHETIC_DATABASE_USERINFO','SYNTHETIC_PLAIN_VALUE'])assert.ok(!output.includes(canary));
 assert.equal(parsed.frames[0].status,'ok');
 assert.match(output,/\[REDACTED\]/);
});
test('valid zero, empty-string and typed IDs remain distinct, with honest notification and error status',()=>{
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'numeric'}},
  {jsonrpc:'2.0',id:'1',method:'tools/call',params:{name:'string'}},
  {jsonrpc:'2.0',id:'1',result:{structuredContent:{marker:'string'}}},
  {jsonrpc:'2.0',id:1,result:{structuredContent:{marker:'numeric'}}},
  {jsonrpc:'2.0',id:0,method:'tools/call',params:{name:'zero'}},{jsonrpc:'2.0',id:0,result:null},
  {jsonrpc:'2.0',id:'',method:'tools/call',params:{name:'empty'}},{jsonrpc:'2.0',id:'',result:false},
  {jsonrpc:'2.0',method:'notifications/initialized'},
  {jsonrpc:'2.0',id:2,method:'tools/call'},{jsonrpc:'2.0',id:2,error:{code:-32602,message:'fictional'}}
 ]));
 assert.equal(parsed.anomalies.length,0);
 assert.equal((parsed.frames[0].response as {result:{structuredContent:{marker:string}}}).result.structuredContent.marker,'numeric');
 assert.equal((parsed.frames[1].response as {result:{structuredContent:{marker:string}}}).result.structuredContent.marker,'string');
 assert.deepEqual(parsed.frames.map(f=>f.status),['ok','ok','ok','ok','notification','error']);
 assert.equal((parsed.frames[2].response as {result:unknown}).result,null);
 assert.equal((parsed.frames[3].response as {result:unknown}).result,false);
});
test('null or invalid IDs and malformed request/response shapes are not falsely paired',()=>{
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:null,method:'tools/call'},{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},
  {jsonrpc:'2.0',id:true,method:'tools/call'},{jsonrpc:'2.0',id:true,result:{}},
  {jsonrpc:'2.0',id:4,method:'tools/call',params:5},{jsonrpc:'2.0',id:4,result:{}},
  {jsonrpc:'2.0',id:5,method:'tools/call'},{jsonrpc:'2.0',id:5,error:{code:0.1,message:'bad code'}},
  {jsonrpc:'2.0',id:5,result:{isError:true}},
  {jsonrpc:'2.0',id:6,method:'tools/call',result:{}},{jsonrpc:'2.0',id:6,result:{}}
 ]));
 assert.deepEqual(parsed.frames.map(f=>f.status),['ambiguous','invalid','tool error']);
 assert.equal(parsed.frames[0].response,null);
 assert.equal(parsed.frames[1].response,null);
 assert.ok(parsed.anomalies.length>=8);
 assert.throws(()=>parseCapture(JSON.stringify({jsonrpc:'2.0',id:7,result:{tools:[{name:'must_not_import'}]},error:{code:-1,message:'malformed'}})),/No JSON-RPC messages/);
});
test('ID reuse after completed call works; reuse after ambiguous outstanding IDs remains unattributed',()=>{
 const parsed=parseCapture(JSON.stringify([
  {jsonrpc:'2.0',id:1,method:'tools/call'},{jsonrpc:'2.0',id:1,result:1},
  {jsonrpc:'2.0',id:1,method:'tools/call'},{jsonrpc:'2.0',id:1,result:2},
  {jsonrpc:'2.0',id:2,method:'tools/call'},{jsonrpc:'2.0',id:2,method:'tools/call'},{jsonrpc:'2.0',id:2,result:1},
  {jsonrpc:'2.0',id:2,method:'tools/call'},{jsonrpc:'2.0',id:2,result:2}
 ]));
 assert.deepEqual(parsed.frames.map(f=>f.status),['ok','ok','ambiguous','ambiguous','ambiguous']);
 assert.ok(parsed.frames.slice(2).every(f=>f.response===null&&f.durationMs===null));
});

test('unsafe numeric identifiers are never paired after JSON number rounding',()=>{
 const raw='[{"jsonrpc":"2.0","id":9007199254740992,"method":"tools/call"},{"jsonrpc":"2.0","id":9007199254740993,"result":{"fictional":true}},{"jsonrpc":"2.0","id":0.25,"method":"tools/call"},{"jsonrpc":"2.0","id":0.25,"result":true}]';
 const parsed=parseCapture(raw);
 assert.deepEqual(parsed.frames.map(f=>f.status),['ambiguous','ambiguous']);
 assert.ok(parsed.frames.every(f=>f.response===null));
 assert.equal(parsed.anomalies.length,4);
});


test('duplicate observed tool definitions cannot silently select the last output schema',()=>{
 const tools=[{name:'fixture',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{x:{type:'string'}}}},{name:'fixture',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{x:{type:'integer'}}}}];
 assert.ok(inspectTools(tools).violations.some(v=>v.rule==='MCP-TOOL-NAME-AMBIGUOUS'));
 const {frames}=parseCapture(JSON.stringify([{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture'}},{jsonrpc:'2.0',id:1,result:{structuredContent:{x:1}}}]));
 const issues=inspectResults(frames,tools);assert.equal(issues.length,1);assert.match(issues[0].message,/multiple observed definitions/);
});
