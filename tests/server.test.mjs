import test from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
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

test('actual review workers mask query credentials and name prefixes before bounding output; marker identities remain uncertain',async()=>{
 const app=await start(0),base='http://127.0.0.1:'+app.address().port;
 const send=(path,value)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify(value)});
 const url='https://fixture.invalid/path?api%5Fkey=SYNTHETIC_QUERY_SECRET&view=public';
 const safe='https://fixture.invalid/path?view=public';
 const marker='[REDACTED KEY 2]',secret='sk-SYNTHETIC_NAME_TOKEN_12345';
 const rows=[{jsonrpc:'2.0',id:1,method:'tools/list'},
  {jsonrpc:'2.0',id:1,result:{tools:[{name:marker,inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'integer'}}}}]}},
  {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:marker,arguments:{resource:url,safe,headers:[['authorization','SYNTHETIC_SHORT_HEADER']]}}},
  {jsonrpc:'2.0',id:2,result:{structuredContent:{count:'bad',url}}}];
 try{
  for(const format of [undefined,'mcporter']){
   const limit=format?48:80,prefix='x'.repeat(limit-10);
   const text=format?rows.map((row,i)=>JSON.stringify({...row,_meta:{dir:i%2?'recv':'send',server:'fixture',ts:'2027-01-01T00:00:00.000Z'}})).join('\n'):JSON.stringify(rows);
   const res=await send('/api/capture',{name:prefix+secret,text,...(format?{format}:{})});
   assert.equal(res.status,200);const value=await res.json(),cap=format?value.captures[0]:value;
   assert.equal(cap.name,prefix+'[REDACTED]'+(format?' / server-1 / send':''));
   assert.equal(cap.frames[1].status,'ok');
   assert.equal(cap.frames[1].request.params.arguments.resource,'[REDACTED]');
   assert.equal(cap.frames[1].request.params.arguments.safe,safe);
   assert.equal(cap.inputReviews[0].reason,'masked-evidence');
   assert.equal(cap.resultIssues.length,1);assert.match(cap.resultIssues[0].message,/masked tool name/);
   assert.doesNotMatch(JSON.stringify(value),/sk-SYNTHETIC|SYNTHETIC_QUERY_SECRET|SYNTHETIC_SHORT_HEADER/);
  }
  const response=await send('/api/config-review',{mcpServers:{fixture:{url,headers:{'x-api-key':'SYNTHETIC_HEADER_SECRET'},oauth:{clientId:'SYNTHETIC_CLIENT_ID'},tools:[{name:'read_note',scope:url},{name:marker}]}}});
  assert.equal(response.status,200);const report=await response.json();assert.equal(report.triples[0].scope,'[REDACTED]');assert.equal(report.triples[1].toolName,undefined);
  assert.doesNotMatch(JSON.stringify(report),/SYNTHETIC_QUERY_SECRET|SYNTHETIC_HEADER_SECRET|SYNTHETIC_CLIENT_ID/);
 }finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});

test('actual foreground server worker suppresses source-derived validator diagnostics and continues reviewing',()=>{
 const run=spawnSync(process.execPath,[fileURLToPath(new URL('./fixtures/server-diagnostic-probe.mjs',import.meta.url))],{encoding:'utf8',timeout:15000});
 assert.equal(run.error,undefined);assert.equal(run.status,0,run.stderr);
 assert.equal(run.stdout.trim(),'Fictional review completed and admission recovered.');
 assert.equal(run.stderr,'');
});
