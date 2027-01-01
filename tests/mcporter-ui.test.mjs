import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
function scope(server,initiator,duration,required=false){
 const tool={name:'shared_tool',description:'Fictional scoped tool',inputSchema:required?{type:'object',properties:{x:{type:'string'}},required:['x']}:{type:'object'}};
 return {name:'Fictional recording '+server+' '+initiator,frames:[{ordinal:0,rpcId:'1',method:'tools/call',toolName:'shared_tool',status:'ok',durationMs:duration,request:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'shared_tool'}},response:{jsonrpc:'2.0',id:1,result:{structuredContent:{source:server}}},timestamp:'2027-01-01T00:00:00Z'}],tools:[tool],anomalies:[],surfaceObserved:true,surfaceCoverage:'observed',inspection:{violations:[],findings:[]},resultIssues:required?[{ordinal:0,tool:'shared_tool',path:'/result',message:'Fictional scope B issue'}]:[],provenance:{format:'mcporter',server,initiator,sessionContinuity:'unknown',lifecycleCount:1}};
}
test('explicit MCPorter import retains independent scopes, exports provenance and refuses invalid or over-limit batches atomically',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),outbound=[],errors=[],requests=[];
  let scopedPayload={kind:'mcporter-scopes',captures:[scope('server-1','send',10),scope('server-1','recv',900,true),scope('server-2','send',40)]};
  await context.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base+'/')&&!url.startsWith('blob:')){outbound.push(url);return route.abort()}
   if(url.endsWith('/api/capture')&&route.request().method()==='POST'){
    const body=route.request().postDataJSON();requests.push(body);
    if(body.format==='mcporter')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(scopedPayload)});
   }
   return route.continue();
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  const modal=page.getByRole('dialog',{name:'Import capture'});
  const captures=page.locator('.capture-list .capture-item');
  const open=async(format='generic')=>{
   await page.locator('.top-actions button').click();
   await modal.waitFor();
   assert.equal(await modal.locator('#capture-format').inputValue(),'generic');
   if(format==='mcporter')await modal.locator('#capture-format').selectOption('mcporter');
  };
  const submit=async()=>{await modal.getByRole('button',{name:'Import capture',exact:true}).click()};
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const select=async(server,initiator)=>{await captures.filter({hasText:'Fictional recording '+server+' '+initiator}).click()};
  await open();await modal.getByRole('button',{name:'Load fictional example'}).click();await submit();await modal.waitFor({state:'hidden'});
  assert.ok(!Object.hasOwn(requests[0],'format'),'generic API contract unchanged');
  assert.equal(await captures.count(),1);
  await open('mcporter');assert.equal(await modal.getByRole('button',{name:'Load fictional example'}).count(),0);
  await modal.locator('#capture-name').fill('Fictional MCPorter batch');
  await modal.locator('#capture-text').fill('{"fictional":"route fixture only"}');
  await submit();await modal.waitFor({state:'hidden'});
  assert.equal(requests.at(-1).format,'mcporter');assert.equal(await captures.count(),4);
  const provenance=page.getByLabel('Capture provenance');
  assert.match(await provenance.textContent(),/server-1.*initiator send.*continuity unknown/);
  assert.equal(await page.locator('.traffic-table tbody tr').count(),1);
  await nav('Metrics').click();
  assert.match(await page.locator('.data-table').textContent(),/10 ms/);
  assert.doesNotMatch(await page.locator('.data-table').textContent(),/900 ms|40 ms/);
  // Forward names may be compared only as names; reverse/client-served scope is excluded.
  await nav('Config review').click();
  await page.locator('#config-json').fill(JSON.stringify({mcpServers:{fixture:{tools:[{name:'shared_tool',scope:'fictional'}]}}}));
  await page.getByRole('button',{name:'Run static review'}).click();
  await page.getByRole('heading',{name:'Review results'}).waitFor();
  const match=page.getByText('Matching names',{exact:true}).locator('..');
  assert.match(await match.textContent(),/1\s*\/\s*1/);
  assert.match(await page.locator('.config-results').textContent(),/aliases are local to each recording and do not identify a configured server/);
  await select('server-1','recv');
  assert.match(await page.locator('.config-results').textContent(),/receive-initiated.*served by the recording client.*excluded from configured-server name comparison/);
  assert.equal(await match.count(),0,'reverse scope must not fabricate a name-match count');
  await select('server-1','send');
  assert.match(await match.textContent(),/1\s*\/\s*1/);
  await nav('Tools').click();await page.getByRole('button',{name:'Pin snapshot'}).click();
  await select('server-1','recv');await nav('Metrics').click();
  assert.match(await provenance.textContent(),/server-1.*initiator recv/);
  assert.match(await page.locator('.data-table').textContent(),/900 ms/);
  assert.doesNotMatch(await page.locator('.data-table').textContent(),/10 ms|40 ms/);
  await nav('Traffic').click();assert.equal(await page.locator('.traffic-table tbody tr').count(),1);
  await page.getByRole('button',{name:'Preview export'}).click();
  const exp=page.getByRole('dialog',{name:'Preview redacted export'});
  const exported=JSON.parse(await exp.locator('.export-preview').textContent());
  assert.deepEqual(exported.capture.provenance,scopedPayload.captures[1].provenance);
  assert.equal(exported.frames.length,1);assert.equal(exported.frames[0].durationMs,900);
  assert.equal(exported.metrics[0].calls,1);assert.equal(exported.resultIssues[0].message,'Fictional scope B issue');
  await exp.getByRole('button',{name:'Close export'}).click();
  await select('server-2','send');await nav('Traffic').click();
  await page.getByRole('button',{name:'Preview export'}).click();
  const other=JSON.parse(await exp.locator('.export-preview').textContent());
  assert.equal(other.capture.provenance.server,'server-2');
  assert.deepEqual(other.resultIssues,[]);assert.equal(other.metrics[0].p50,40);
  await exp.getByRole('button',{name:'Close export'}).click();
  await select('server-1','recv');await nav('Tools').click();await page.getByRole('button',{name:'Pin snapshot'}).click();
  await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:2});
  const comparison=page.locator('.diff-results');
  assert.match(await comparison.textContent(),/Independent capture scopes.*session continuity/);
  assert.match(await comparison.textContent(),/0 potentially breaking/);
  assert.match(await comparison.textContent(),/inputSchema.x became required/);

  // Malformed, duplicate, over-count and response/workspace-byte rejection must not admit a prefix.
  async function rejected(payload,pattern){
   scopedPayload=payload;
   await open('mcporter');await modal.locator('#capture-name').fill('Rejected batch');await modal.locator('#capture-text').fill('{"fictional":"rejected"}');
   await submit();
   const alert=modal.getByRole('alert');await alert.waitFor();assert.match(await alert.textContent(),pattern);
   assert.equal(await modal.locator('#capture-text').inputValue(),'{"fictional":"rejected"}');
   assert.equal(await captures.count(),4,'no partial capture admission');
   await modal.getByRole('button',{name:'Cancel'}).click();
  }
  await rejected({kind:'mcporter-scopes',captures:[scope('server-1','send',1),scope('server-1','send',2)]},/Invalid MCPorter scope response/);
  const malformed=scope('server-3','send',2);malformed.frames[0].status={bad:true};
  await rejected({kind:'mcporter-scopes',captures:[scope('server-1','send',1),malformed]},/Invalid MCPorter scope response/);
  await rejected({kind:'mcporter-scopes',captures:Array.from({length:7},(_,i)=>scope('server-'+(i+1),'send',i))},/exceed 10 captures/);
  const oversized=scope('server-3','send',5);oversized.frames[0].request={blob:'x'.repeat(8*1024*1024)};
  await rejected({kind:'mcporter-scopes',captures:[oversized]},/MCPorter response exceeds 8 MiB/);
  const nearly=scope('server-3','send',5);nearly.frames[0].request={blob:'x'.repeat(8*1024*1024-1500)};
  const nearPayload={kind:'mcporter-scopes',captures:[nearly]};
  assert.ok(Buffer.byteLength(JSON.stringify(nearPayload))<=8*1024*1024);
  await rejected(nearPayload,/Workspace exceeds 8 MiB/);

  // An identical local alias in an independent import does not establish server identity.
  const another=scope('server-1','send',7,true);another.name='Independent recording server-1 send';
  scopedPayload={kind:'mcporter-scopes',captures:[another]};
  await open('mcporter');await modal.locator('#capture-name').fill('Independent batch');await modal.locator('#capture-text').fill('{}');
  await submit();await modal.waitFor({state:'hidden'});
  assert.equal(await captures.count(),5);
  await nav('Tools').click();await page.getByRole('button',{name:'Pin snapshot'}).click();
  await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:3});
  assert.match(await comparison.textContent(),/Independent capture scopes.*not evidence of changes to the same server/);
  assert.match(await comparison.textContent(),/0 potentially breaking/);

  // Mobile controls and focus remain available when choosing format.
  await page.setViewportSize({width:360,height:844});
  await open('mcporter');
  assert.ok(await modal.locator('#capture-format').isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  assert.deepEqual(outbound,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
});
