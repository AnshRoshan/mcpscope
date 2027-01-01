import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'];const p=candidates.find(x=>x&&existsSync(x));if(!p)throw Error('Set CHROME_PATH to a local Chromium browser.');return p;}
const req=(id,name)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:{value:'SYNTHETIC_PRIVATE_ARGUMENT'}}});
const reply=(id,result)=>({jsonrpc:'2.0',id,result});
const timestamp=(ms)=>new Date(Date.UTC(2027,0,1)+ms).toISOString();
const generic=[
 {message:{jsonrpc:'2.0',id:1,method:'tools/list'},timestamp:timestamp(0)},
 {message:reply(1,{tools:[]}),timestamp:timestamp(1)},
 {message:req(2,'PRIVATE_GENERIC_TOOL'),timestamp:timestamp(100)},
 {message:reply(2,{content:[]}),timestamp:timestamp(100)},
 {message:req(3,'PRIVATE_GENERIC_TOOL'),timestamp:timestamp(200)},
 {message:{jsonrpc:'2.0',id:3,error:{code:-32602,message:'SYNTHETIC_PRIVATE_ERROR'}},timestamp:timestamp(280)},
 {message:req(4,'PRIVATE_GENERIC_TOOL'),timestamp:timestamp(300)},
 {message:{jsonrpc:'2.0',method:'tools/call',params:{name:'PRIVATE_GENERIC_TOOL'}},timestamp:timestamp(301)}
].map(JSON.stringify).join('\n');
const rr=(server,dir,ts,rpc)=>({...rpc,_meta:{server,dir,ts:timestamp(ts)}});
const recording=[
 rr('PRIVATE_SCOPE_B','send',100,req(1,'PRIVATE_SCOPED_TOOL')),
 rr('PRIVATE_SCOPE_B','recv',120,reply(1,{isError:true,content:[]})),
 rr('PRIVATE_SCOPE_B','send',200,req(2,'PRIVATE_SCOPED_TOOL')),
 rr('PRIVATE_SCOPE_B','recv',195,reply(2,{content:[]})),
 rr('PRIVATE_SCOPE_C','send',300,req(1,'PRIVATE_SCOPED_TOOL')),
 rr('PRIVATE_SCOPE_C','recv',500,reply(1,{content:[]}))
].map(JSON.stringify).join('\n');

test('actual retained-capture comparison: explicit separate scopes, sample counts and keyboard/mobile evidence without identity or rate claims',{timeout:90000},async()=>{
 const s=await start(0),base='http://127.0.0.1:'+s.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,320]){
   const ctx=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'}),outbound=[],errors=[],posts=[];
   await ctx.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(base+'/')){outbound.push(u);return r.abort();}if(r.request().method()==='POST')posts.push(new URL(u).pathname);return r.continue();});
   const p=await ctx.newPage();p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
   const nav=p.getByRole('navigation',{name:'Main navigation'}),menu=p.getByRole('button',{name:'Open navigation'});
   const openNav=async()=>{if(width===320){await menu.focus();await p.keyboard.press('Enter');await nav.waitFor();}};
   const goMetrics=async()=>{await openNav();const b=nav.getByRole('button').filter({has:p.getByText('Metrics',{exact:true})});await b.focus();await p.keyboard.press('Enter');};
   const importCapture=async(name,format,input)=>{await p.locator('.top-actions button').click();const d=p.getByRole('dialog',{name:'Import capture'});await d.locator('#capture-format').selectOption(format);await d.locator('#capture-name').fill(name);await d.locator('#capture-text').fill(input);await d.getByRole('button',{name:'Import capture',exact:true}).click();await d.waitFor({state:'hidden'});};
   await importCapture('Generic fixture','generic',generic);await goMetrics();
   const region=p.getByRole('region',{name:'Compare recorded tool-call evidence'}),a=region.getByLabel('Capture A'),b=region.getByLabel('Capture B');
   await region.waitFor();assert.match(await region.getByRole('status').innerText(),/Import at least two/);assert.equal(await region.locator('table').count(),0);
   await importCapture('Independent scoped recording','mcporter',recording);await goMetrics();await region.waitFor();
   assert.equal(await a.inputValue(),'');assert.equal(await b.inputValue(),'');
   const al=await a.locator('option').allTextContents();assert.deepEqual(al,['Choose a capture','Capture 1: Generic fixture','Capture 2: Independent scoped recording / server-1 / send','Capture 3: Independent scoped recording / server-2 / send']);
   await a.focus();assert.ok(await a.evaluate(el=>el===document.activeElement));
   // Native select popups have different arrow-key behavior across platforms.
   // Test actual keyboard reachability with Tab and explicit native selection.
   await a.selectOption({label:al[1]});assert.equal(await a.locator('option:checked').textContent(),al[1]);
   await p.keyboard.press('Tab');assert.ok(await b.evaluate(el=>el===document.activeElement));
   await b.selectOption({label:al[1]});assert.match(await region.getByRole('status').innerText(),/Choose different captures/);assert.equal(await region.locator('table').count(),0);
   await b.selectOption({label:al[2]});assert.match(await region.getByRole('status').innerText(),/two independent retained captures/);
   const cells=async(label)=>region.getByRole('rowheader',{name:label,exact:true}).locator('..').locator('td').allTextContents();
   const expected={'Frame rows: retained / imported':['5 / 5','2 / 2'],'Retention coverage':['All imported rows retained','All imported rows retained'],'Recorded tool-call requests':['3','2'],'Matched responses':['2','2'],'Result received':['1','1'],'RPC error':['1','0'],'Tool reported error':['0','1'],'Unresolved or invalid correlation':['1','0'],'Matched calls with timing':['2','1'],'Matched calls without timing':['0','1'],'Observed p50 duration':['0 ms','20 ms'],'Observed p95 duration':['80 ms','20 ms']};
   for(const [name,values] of Object.entries(expected))assert.deepEqual(await cells(name),values,name);
   assert.match(await region.innerText(),/No rate.*quality.*server identity.*performance improvement/);
   assert.doesNotMatch(await region.innerText(),/PRIVATE_GENERIC_TOOL|PRIVATE_SCOPED_TOOL|PRIVATE_SCOPE_|SYNTHETIC_PRIVATE_/);
   // Explicit preview and byte-for-byte fixed-name aggregate export include every distribution regardless of visible outcome.
   const handoff=region.locator('.timing-handoff'),preview=handoff.getByLabel('Exact aggregate comparison JSON'),downloadButton=handoff.getByRole('button',{name:'Download aggregate JSON'});
   assert.equal(await handoff.evaluate(el=>el.open),false);assert.equal(await downloadButton.isVisible(),false);
   const chart=region.locator('.duration-dist');await chart.locator('summary').click();await chart.getByLabel('Recorded outcome').selectOption('tool-error');await chart.locator('summary').click();
   await handoff.locator('summary').focus();await p.keyboard.press('Enter');await preview.waitFor();
   const json=await preview.textContent(),artifact=JSON.parse(json);
   assert.doesNotMatch(json,/PRIVATE_GENERIC_TOOL|PRIVATE_SCOPED_TOOL|PRIVATE_SCOPE_|SYNTHETIC_PRIVATE_|Generic fixture|Independent scoped recording|2027-01-01/);
   assert.deepEqual([artifact.before.retainedFrameRows,artifact.before.matchedResponses,artifact.before.recordedToolCallRequests,artifact.before.observedP50Ms,artifact.before.observedP95Ms],[5,2,3,0,80]);
   assert.deepEqual([artifact.after.retainedFrameRows,artifact.after.matchedResponses,artifact.after.toolReportedError,artifact.after.matchedCallsWithoutTiming,artifact.after.observedP50Ms,artifact.after.observedP95Ms],[2,2,1,1,20,20]);
   assert.deepEqual(artifact.before.durationDistribution.allMatched.countsByBand,[1,0,0,1,0,0,0,0]);
   assert.deepEqual(artifact.after.durationDistribution.allMatched.countsByBand,[0,0,1,0,0,0,0,0]);
   assert.equal(artifact.after.durationDistribution.resultReceived.unavailableDuration,1);
   assert.equal(artifact.after.durationDistribution.toolReportedError.timedSamples,1);
   assert.match(await handoff.innerText(),/confidential.*single recorded duration/);
   assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await p.keyboard.press('Tab');assert.ok(await preview.evaluate(el=>el===document.activeElement));
   await p.keyboard.press('Tab');assert.ok(await downloadButton.evaluate(el=>el===document.activeElement));
   const [download]=await Promise.all([p.waitForEvent('download'),p.keyboard.press('Enter')]);
   assert.equal(download.suggestedFilename(),'mcpscope-timing-comparison.json');
   assert.equal(await readFile(await download.path(),'utf8'),json);
   await b.selectOption({label:al[3]});assert.deepEqual(await cells('Observed p95 duration'),['80 ms','200 ms']);
   assert.equal(await handoff.evaluate(el=>el.open),false);assert.equal(await downloadButton.isVisible(),false);
   await handoff.locator('summary').click();assert.equal(JSON.parse(await preview.textContent()).after.observedP95Ms,200);
   await handoff.locator('summary').click();
   // Changing the active per-tool Metrics capture must not alter explicitly selected comparison populations.
   await openNav();await p.locator('.capture-list .capture-item').filter({hasText:'Generic fixture'}).click();assert.deepEqual(await cells('Observed p95 duration'),['80 ms','200 ms']);
   const box=await region.evaluate(e=>({w:e.clientWidth,sw:e.scrollWidth}));assert.ok(box.sw<=box.w+1,'comparison must not hide overflow even at 320px');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'Delete capture'}).click();assert.equal(await a.inputValue(),'');assert.equal(await region.locator('table').count(),0);assert.match(await region.getByRole('status').innerText(),/Choose both captures/);assert.equal(await handoff.count(),0);
   const reset=region.getByRole('button',{name:'Reset comparison'});await reset.focus();await p.keyboard.press('Enter');assert.equal(await b.inputValue(),'');assert.ok(await a.evaluate(el=>el===document.activeElement));
   assert.deepEqual(posts,['/api/capture','/api/capture']);assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
   await ctx.close();
  }
 }finally{if(browser)await browser.close();s.closeAllConnections();await new Promise(r=>s.close(r));}
});
