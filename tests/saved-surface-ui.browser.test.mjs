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
const provenance={format:'mcporter',server:'server-1',initiator:'send',sessionContinuity:'unknown',lifecycleCount:1};
const tool=(name,required=false)=>({name,inputSchema:required?{type:'object',properties:{q:{type:'string'}},required:['q']}:{type:'object'}});
const before={kind:'saved-capture-surface',origin:'supplied-artifact',name:'Saved fictional before',createdAt:'2027-01-01T00:00:00.000Z',surface:[tool('shared_tool'),tool('before_only'),tool('[REDACTED]')],surfaceObserved:true,surfaceCoverage:'observed',frameCoverage:'partial-retained',frameCount:3,retainedFrameCount:1,provenance};
const after={...before,name:'Saved fictional after',createdAt:'2027-01-02T00:00:00.000Z',surface:[tool('shared_tool',true),tool('after_only'),tool('[REDACTED]')],frameCoverage:'all-retained',frameCount:1,retainedFrameCount:1};
// The UI submits exact selected artifact bytes, but only retains the validated response projection.
const artifact=Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(' \n'+JSON.stringify({format:'mcpscope/capture-1',capture:{name:'Fictional input'},frames:[{request:{fixture:'RAW_FRAME_PRIVATE_MARKER'}}],metrics:[{tool:'RAW_METRIC_PRIVATE_MARKER'}]})+'\n')]);
test('Diff loads independent supplied surfaces without creating a capture and rejects invalid/over-limit snapshots atomically',{timeout:120000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage(),blocked=[],errors=[],received=[];
  let projection=before,status=200;
  await context.route('**/*',async r=>{
   const url=r.request().url();
   if(!url.startsWith(base+'/')){blocked.push(url);return r.abort()}
   if(r.request().method()==='POST'&&url.endsWith('/api/saved-surface')){
    received.push(r.request().postDataBuffer());assert.equal(r.request().headers()['content-type'],'application/json');
    return r.fulfill({status,contentType:'application/json',body:JSON.stringify(projection)});
   }
   return r.continue();
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);await page.goto(base);
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  await nav('Diff').click();
  await page.getByRole('heading',{name:'Diff',exact:true}).waitFor();
  const file=page.getByLabel('Load saved capture surface');
  const options=page.locator('#diff-a option');
  const count=async n=>{await page.getByText(n+' snapshots in workspace',{exact:true}).waitFor();assert.equal(await options.count(),n+1);};
  const load=async(buffer=artifact)=>file.setInputFiles({name:'PRIVATE_FILENAME_NEVER_RETAIN.json',mimeType:'application/json',buffer});
  const rejected=async(buffer,pattern,expectedCount)=>{
   await load(buffer);const alert=page.getByRole('alert');await alert.waitFor();
   assert.match(await alert.textContent(),pattern);await count(expectedCount);
  };
  assert.match(await page.locator('#saved-surface-hint').textContent(),/user-supplied artifact is unauthenticated.*no frames, metrics or new capture analysis/);
  assert.equal(await page.getByRole('button',{name:'Pin snapshot'}).count(),0);
  await load();await count(1);
  projection=after;await load();await count(2);
  assert.equal(received.length,2);assert.deepEqual(received[0],artifact);assert.deepEqual(received[1],artifact);
  assert.equal(await page.locator('.capture-list .capture-item').count(),0,'saved snapshots must not fabricate captures');
  assert.match(await options.nth(1).textContent(),/user-supplied, unauthenticated/);
  await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:2});
  const diff=page.locator('.diff-results'),comparison=await diff.textContent();
  assert.match(comparison,/User-supplied artifact evidence is unauthenticated/);
  assert.match(comparison,/Whole-tool additions and removals are unconfirmed/);
  assert.match(comparison,/0 potentially breaking/);
  assert.match(comparison,/1\/3 reported retained frames \(partial\); frames not imported/);
  assert.match(comparison,/inputSchema.q became required/);
  assert.match(comparison,/removal unconfirmed/);assert.match(comparison,/addition unconfirmed/);
  assert.match(comparison,/Masked tool identities not compared.*indeterminate/);
  for(const marker of ['PRIVATE_FILENAME_NEVER_RETAIN','RAW_FRAME_PRIVATE_MARKER','RAW_METRIC_PRIVATE_MARKER'])assert.ok(!(await page.locator('body').innerText()).includes(marker));
  await nav('Traffic').click();await page.getByRole('heading',{name:'Inspect an MCP capture'}).waitFor();
  await nav('Metrics').click();await page.getByRole('heading',{name:'Inspect an MCP capture'}).waitFor();
  await nav('Diff').click();await count(2);

  // Bad file bytes are rejected before POST. Bad response shapes retain existing snapshots.
  const initialPosts=received.length;
  await rejected(Buffer.alloc(1024*1024+1,120),/exceeds 1 MiB/,2);
  await rejected(Buffer.from([0xc3,0x28]),/not valid UTF-8/,2);
  assert.equal(received.length,initialPosts);
  projection={...after,frames:[{fixture:'SHOULD_NOT_RETAIN'}]};await rejected(artifact,/Invalid saved-surface response/,2);
  projection={...after,createdAt:'not-a-timestamp'};await rejected(artifact,/Invalid saved-surface response/,2);
  projection={...after,frameCoverage:'partial-retained',frameCount:1,retainedFrameCount:1};await rejected(artifact,/Invalid saved-surface response/,2);
  projection={...after,provenance:{...provenance,server:'RAW_SERVER_NAME'}};await rejected(artifact,/Invalid saved-surface response/,2);
  projection={...after,surface:[{name:'large',description:'x'.repeat(1024*1024)}]};await rejected(artifact,/response exceeds 1 MiB/,2);
  status=400;projection={error:'SYNTHETIC_SERVER_ERROR'};await rejected(artifact,/could not be loaded/,2);status=200;

  // Distinct large projected snapshots share the existing 8 MiB workspace budget.
  projection={...after,name:'Large fictional surface',surface:[{name:'large',description:'x'.repeat(950000)}]};
  assert.ok(Buffer.byteLength(JSON.stringify(projection))<1024*1024);
  for(let n=3;n<=10;n++){await load();await count(n);}
  await rejected(artifact,/Workspace exceeds 8 MiB/,10);
  assert.equal(await page.locator('.capture-list .capture-item').count(),0);

  // Saved-only workspaces can be cleared without needing a live capture.
  await nav('Settings').click();page.once('dialog',d=>d.accept());
  const clear=page.getByRole('button',{name:'Clear capture workspace'});assert.ok(await clear.isEnabled());await clear.click();
  await nav('Diff').click();await count(0);
  // Snapshot count cap is independent from memory cap.
  projection={...before,name:'Small fictional surface',surface:[]};
  for(let n=1;n<=50;n++){await load();await count(n);}
  const beforeLimitPosts=received.length;
  await rejected(artifact,/Workspace limit: 50 snapshots/,50);
  assert.equal(received.length,beforeLimitPosts,'capacity checked before API request');
  await page.setViewportSize({width:360,height:844});
  assert.ok(await file.isVisible()||await file.evaluate(el=>el.getClientRects().length>0),'file picker remains available on mobile');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
});
