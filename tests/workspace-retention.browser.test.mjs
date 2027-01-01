import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

const browserPath=()=>[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
const empty=()=>({captures:[],frames:[],snapshots:[]});
const id='00000000-0000-4000-8000-000000000000',date='2027-01-01T00:00:00.000Z',hex='0'.repeat(64);
const cap=8_388_608;
const amount=n=>n.toLocaleString('en-US');
const serialized=data=>Buffer.byteLength(JSON.stringify(data),'utf8');
const fixture=JSON.stringify([
 {jsonrpc:'2.0',id:1,method:'tools/list'},
 {jsonrpc:'2.0',id:1,result:{tools:[{name:'fictional_lookup',description:'Fictional Ω description',inputSchema:{type:'object'}}]}}
]);

function suppliedArtifact(name='Fictional independent Ω snapshot',description='Small fictional surface'){
 return Buffer.from(JSON.stringify({format:'mcpscope/capture-1',partial:false,frameCoverage:'all-retained',capture:{name,createdAt:date,frameCount:0,tools:[{name:'fictional_lookup',description,inputSchema:{type:'object'}}],surfaceObserved:true,surfaceCoverage:'observed'},frames:[]}));
}
function expectedSaved(projection){
 return {id,captureId:null,origin:'supplied-artifact',label:projection.name,createdAt:projection.createdAt,surface:projection.surface,surfaceObserved:true,surfaceCoverage:projection.surfaceCoverage,frameCoverage:projection.frameCoverage,frameCount:projection.frameCount,retainedFrameCount:projection.retainedFrameCount,fingerprint:hex,...(projection.provenance?{provenance:projection.provenance}:{})};
}
function expectedCapture(projection){
 assert.equal(projection.frames.length,1);
 assert.deepEqual(projection.inputReviews,[]);
 const capture={id,schemaEvidence:[],name:projection.name,createdAt:date,frameCount:projection.frames.length,tools:projection.tools,anomalies:projection.anomalies,surfaceObserved:projection.surfaceObserved===true,surfaceCoverage:projection.surfaceCoverage,inspection:projection.inspection,resultIssues:projection.resultIssues};
 return {capture,frames:projection.frames.map(data=>({id,captureId:id,data}))};
}
function expectedPinned(capture,label){
 return {id,captureId:id,label,fingerprint:hex,surface:capture.tools,surfaceObserved:capture.surfaceObserved,surfaceCoverage:capture.surfaceCoverage,createdAt:date};
}
// Independent expected byte arithmetic uses worker response projections and fixed-length
// UUID/fingerprint/timestamp placeholders, not UI state or the production size helper.
async function withApp(check){
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  const executablePath=browserPath();assert.ok(executablePath,'Set CHROME_PATH to an installed Chromium-family browser.');
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});
  const posts=[],blocked=[],errors=[];
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base+'/')||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
   blocked.push(url);return route.abort();
  });
  const page=await context.newPage();
  page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname);});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/Encountered two children|Content Security Policy/i.test(m.text()))errors.push(m.text());});
  page.setDefaultTimeout(10000);await page.goto(base);
  const nav=async name=>{
   if(await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Open navigation'}).click();
   await page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})}).click();
  };
  const panel=page.getByRole('region',{name:'Capture workspace retention'});
  const clear=panel.getByRole('button',{name:'Clear capture workspace'});
  const status=async data=>{
   await nav('Settings');await panel.waitFor();
   for(const [label,used,limit,unit] of [['Capture slots',data.captures.length,10,'slots'],['Snapshot slots',data.snapshots.length,50,'slots'],['Serialized workspace bytes',serialized(data),cap,'bytes']]){
    const meter=panel.getByRole('meter',{name:label,exact:true});
    await meter.waitFor();
    assert.deepEqual(await meter.evaluate(el=>[el.value,el.max]),[used,limit],label);
    const spoken=amount(used)+' of '+amount(limit)+' '+unit+' used; '+amount(limit-used)+' '+unit+' remaining.';
    assert.equal(await meter.getAttribute('aria-valuetext'),spoken);
    assert.match(await meter.locator('..').textContent(),new RegExp(amount(limit-used)+' '+unit+' remaining'));
   }
   assert.equal(await panel.getByText('Retained frame rows',{exact:true}).locator('..').locator('dd').textContent(),amount(data.frames.length));
   assert.equal(await clear.isEnabled(),Boolean(data.captures.length||data.snapshots.length));
   assert.equal(await panel.getByRole('button',{name:'Clear capture workspace'}).count(),1);
   assert.doesNotMatch(await panel.textContent(),/fictional_lookup|Fictional Ω capture|Fictional independent Ω snapshot|FICTIONAL_PRIVATE_MARKER/);
   assert.match(await panel.textContent(),/not browser RAM.*not secure erasure/s);
  };
  const beginImport=async(name,text=fixture,format='generic')=>{
   await page.locator('.top-actions button').click();const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.locator('#capture-format').selectOption(format);
   await modal.locator('#capture-name').fill(name);await modal.locator('#capture-text').fill(text);return modal;
  };
  const capture=async name=>{
   const modal=await beginImport(name);
   const reply=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   const response=await reply;assert.equal(response.status(),200);
   const projection=await response.json();await modal.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
   return expectedCapture(projection);
  };
  const load=async(buffer,admitted=true)=>{
   const reply=page.waitForResponse(r=>r.url()===base+'/api/saved-surface'&&r.request().method()==='POST');
   await page.getByLabel('Load saved capture surface').setInputFiles({name:'fictional-surface.json',mimeType:'application/json',buffer});
   const response=await reply;assert.equal(response.status(),200);const projection=await response.json();
   if(admitted)await page.getByRole('status').filter({hasText:'Saved capture surface loaded'}).waitFor();
   return expectedSaved(projection);
  };
  const count=async n=>{await page.getByText(n+' snapshots in workspace',{exact:true}).waitFor();assert.equal(await page.locator('#diff-a option').count(),n+1);};
  const pin=async(label,n)=>{
   await page.getByLabel('PIN CURRENT SURFACE').fill(label);
   await page.locator('.diff-controls').getByRole('button',{name:'Pin snapshot'}).click();
   await count(n);
  };
  const clearAll=async(accept=true)=>{
   let message;
   page.once('dialog',async d=>{message=d.message();await(accept?d.accept():d.dismiss());});
   await clear.focus();await page.keyboard.press('Enter');
   assert.match(message,/Configuration and TOML reviews and downloaded files are not affected/);
   if(accept){
    await page.getByRole('status').filter({hasText:'Workspace data deleted.'}).waitFor();
    assert.ok(await panel.getByRole('heading',{name:'Capture workspace retention'}).evaluate(el=>el===document.activeElement),'accepted clear restores focus');
   }
  };
  await check({page,context,nav,panel,clear,status,beginImport,capture,load,count,pin,clearAll,posts});
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}

test('actual capture-slot cap, atomic scoped rejection, linked snapshot deletion, clear and independent review retention',{timeout:150000},()=>withApp(async({page,nav,panel,status,beginImport,capture,load,count,pin,clearAll,posts})=>{
 const data=empty();
 await status(data);
 // Other reviews are independent state, not represented in the capture budget.
 await nav('Config review');await page.getByRole('button',{name:'Load fictional example',exact:true}).click();
 await page.getByRole('button',{name:'Run static review'}).click();await page.getByRole('heading',{name:'Review results'}).waitFor();
 await page.getByRole('button',{name:'Pin as baseline'}).click();
 const toml=page.locator('details.codex-inventory');
 await toml.locator(':scope > summary').click();await toml.getByRole('button',{name:'Load fictional TOML example'}).click();
 await toml.getByRole('button',{name:'Run Codex inventory'}).click();await toml.getByRole('region',{name:'Declaration inventory'}).waitFor();
 await status(data);
 for(let i=1;i<=9;i++){
  const out=await capture('Fictional Ω capture '+i);data.captures.push(out.capture);data.frames.push(...out.frames);
 }
 await status(data);
 // Real multi-scope worker returns three captures; UI must reject the entire over-slot import.
 const scoped=await readFile(new URL('../docs/examples/mcporter.ndjson',import.meta.url),'utf8');
 let modal=await beginImport('Fictional rejected scope',scoped,'mcporter');
 const reply=page.waitForResponse(r=>r.url().endsWith('/api/capture')&&r.request().method()==='POST');
 await modal.getByRole('button',{name:'Import capture',exact:true}).click();const response=await reply;assert.equal(response.status(),200);
 assert.equal((await response.json()).captures.length,3);
 await modal.getByRole('alert').waitFor();assert.match(await modal.getByRole('alert').textContent(),/exceed 10 captures/);
 await modal.getByRole('button',{name:'Cancel'}).click();
 await status(data);
 const tenth=await capture('Fictional Ω capture 10');data.captures.push(tenth.capture);data.frames.push(...tenth.frames);
 await status(data);
 const before=posts.length;modal=await beginImport('Fictional rejected eleventh');
 await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.getByRole('alert').waitFor();
 assert.match(await modal.getByRole('alert').textContent(),/Workspace limit reached/);assert.equal(posts.length,before);
 await modal.getByRole('button',{name:'Cancel'}).click();await status(data);
 await nav('Diff');
 const label='Fictional linked pin';await pin(label,1);data.snapshots.push(expectedPinned(tenth.capture,label));
 data.snapshots.push(await load(suppliedArtifact()));await count(2);await status(data);
 // Removing the active capture releases its frames/pinned snapshot but not independently supplied surface.
 await nav('Traffic');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Delete capture'}).click();
 data.captures.pop();data.frames.splice(data.frames.length-tenth.frames.length);data.snapshots.shift();
 await status(data);
 await clearAll(false);await status(data);
 for(const width of [320,360,1280]){
  await page.setViewportSize({width,height:850});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'viewport '+width);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'panel '+width);
 }
 await clearAll();await status(empty());
 await nav('Traffic');assert.equal(await page.getByRole('button',{name:'Preview export'}).count(),0);
 await nav('Config review');assert.ok(await page.getByRole('heading',{name:'Review results'}).isVisible());
 assert.ok(await page.getByRole('button',{name:'Clear baseline'}).isEnabled());assert.ok(await page.getByText('Baseline rule fingerprints',{exact:true}).isVisible());
 assert.ok(await toml.getByRole('region',{name:'Declaration inventory'}).isVisible());
 await page.reload();await page.getByRole('heading',{name:'Configuration review'}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);
 assert.equal(await toml.getByRole('region',{name:'Declaration inventory'}).count(),0);
 await status(empty());
}));

test('actual saved-surface worker and local pinning enforce the shared byte cap and the exact snapshot-slot limit',{timeout:150000},()=>withApp(async({page,nav,status,load,count,pin,capture,clearAll,posts})=>{
 const data=empty();
 await nav('Diff');
 // UTF-8 multibyte payload keeps input/output beneath 1 MiB, but nine retained
 // snapshots would exceed the shared 8 MiB. All reviews use the real worker.
 const large=suppliedArtifact('Large fictional surface Ω','界'.repeat(314_000));
 assert.ok(large.length<1_048_576&&large.length>940_000);
 for(let i=1;i<=8;i++){data.snapshots.push(await load(large));await count(i);}
 assert.ok(serialized(data)<cap);
 await status(data);await nav('Diff');
 const rejected=await load(large,false);assert.ok(serialized({...data,snapshots:[...data.snapshots,rejected]})>cap);
 await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/Workspace exceeds 8 MiB/);
 await count(8);await status(data);
 await nav('Traffic');assert.equal(await page.getByRole('button',{name:'Preview export'}).count(),0);
 await status(data);await clearAll();await status(empty());
 const out=await capture('Fictional Ω capture 1');const countData={captures:[out.capture],frames:out.frames,snapshots:[]};
 await nav('Diff');countData.snapshots.push(await load(suppliedArtifact()));await count(1);
 for(let n=2;n<=50;n++){
  const label='Fictional pin '+n;await pin(label,n);
  countData.snapshots.push(expectedPinned(out.capture,label));
 }
 assert.ok(serialized(countData)<cap);
 await status(countData);await nav('Diff');
 await page.getByLabel('PIN CURRENT SURFACE').fill('FICTIONAL_PRIVATE_MARKER');
 await page.locator('.diff-controls').getByRole('button',{name:'Pin snapshot'}).click();
 await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/Workspace limit: 50 snapshots/);await count(50);
 const before=posts.length;
 await page.getByLabel('Load saved capture surface').setInputFiles({name:'fictional-surface.json',mimeType:'application/json',buffer:suppliedArtifact()});
 await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').textContent(),/Workspace limit: 50 snapshots/);
 assert.equal(posts.length,before,'snapshot slot cap is checked before POST');await count(50);
 await status(countData);await clearAll();await status(empty());
 await nav('Diff');await count(0);assert.equal(await page.getByLabel('PIN CURRENT SURFACE').count(),0);
 await capture('Fresh fictional capture');await nav('Diff');
 assert.equal(await page.getByLabel('PIN CURRENT SURFACE').inputValue(),'','clear removes a previously entered snapshot-label draft');
 await page.reload();await status(empty());
}));
