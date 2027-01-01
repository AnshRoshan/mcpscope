import test from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
test('loopback UI and integrated review endpoints',async()=>{
 const app=await start(0);
 const base='http://127.0.0.1:'+app.address().port;
 const send=(path,value,origin=base)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(value)});
 try{
  const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/MCPscope/);assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
  assert.equal((await fetch(base+'/app.js')).status,200);
  assert.equal((await fetch(base+'/app.css')).status,200);
  assert.equal((await fetch(base+'/unknown')).status,404);
  const bad=await send('/api/config-review',{},'https://other.invalid');assert.equal(bad.status,403);
  const config={mcpServers:{synthetic:{command:'DO_NOT_EXECUTE_CANARY',url:'https://example.invalid',env:{DEMO_TOKEN:'synthetic-secret-value'},tools:[{name:'read_email'},{name:'send_message'}]}}};
  const scan=await send('/api/config-review',config);assert.equal(scan.status,200);const report=await scan.json();
  assert.ok(report.findings.some(f=>f.ruleId==='injection-write'));assert.ok(report.findings.some(f=>f.ruleId==='remote-transport'));
  const serialized=JSON.stringify(report);assert.ok(!serialized.includes('synthetic-secret-value'));assert.ok(!serialized.includes('DO_NOT_EXECUTE_CANARY'));
  const invalid=await send('/api/config-review',{invalid:'do-not-echo-this'});assert.equal(invalid.status,400);assert.ok(!(await invalid.text()).includes('do-not-echo-this'));
  const tooLarge=await send('/api/config-review',{extra:'x'.repeat(200001)});assert.equal(tooLarge.status,413);
  const surface={jsonrpc:'2.0',id:1,result:{tools:[{name:'read_email',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}}]}};
  const msgs=[surface,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_email',authorization:'Bearer synthetic-private-1234'}},{jsonrpc:'2.0',id:2,result:{structuredContent:{count:'bad'}}}].map(x=>JSON.stringify(x)).join('\n');
  const cap=await send('/api/capture',{name:'Synthetic',text:msgs});assert.equal(cap.status,200);const captured=await cap.json();assert.equal(captured.tools.length,1);assert.equal(captured.frames.length,1);assert.equal(captured.frames[0].durationMs,null);assert.equal(captured.resultIssues.length,1);assert.ok(!JSON.stringify(captured).includes('synthetic-private-1234'));
  const field=['gho','SYNTHETIC_HTTP_MAP_KEY_123456789'].join('_');
  const auth='Basic '+Buffer.from('fixture:SYNTHETIC_HTTP_BASIC').toString('base64');
  const retainedInput=JSON.stringify([
   {jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'fixture',arguments:{headers:[['Authorization',auth]],secretMap:{[field]:'not retained'},resource:'https://fixture:SYNTHETIC_HTTP_URI@fixture.invalid'}}},
   {jsonrpc:'2.0',id:10},
   {jsonrpc:'2.0',id:11,method:'tools/call'},{jsonrpc:'2.0',id:11,method:'tools/call'},{jsonrpc:'2.0',id:11,result:{}}
  ]);
  const retainedResponse=await send('/api/capture',{name:'Synthetic boundary fixture',text:retainedInput});
  assert.equal(retainedResponse.status,200);const retained=await retainedResponse.json();
  assert.deepEqual(retained.frames.map(f=>f.status),['pending','ambiguous','ambiguous']);
  for(const canary of [field,auth,'SYNTHETIC_HTTP_URI'])assert.ok(!JSON.stringify(retained).includes(canary));
  const scannerResponse=await send('/api/config-review',{mcpServers:{fictional:{tools:[{name:'read_file',scope:'Bearer SYNTHETIC_HTTP_STATIC_SCOPE'}]}}});
  assert.equal(scannerResponse.status,200);assert.ok(!(await scannerResponse.text()).includes('SYNTHETIC_HTTP_STATIC_SCOPE'));
 }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});
