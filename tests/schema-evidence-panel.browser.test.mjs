import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){const c=[process.env.CHROME_PATH, process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];const p=c.find(x=>x&&existsSync(x));if(!p)throw Error('Set CHROME_PATH to an installed Chromium-family browser.');return p;}
// Native select popups use platform-specific key handling. Exercise keyboard reachability
// with Tab, then dispatch the actual selection through Playwright's native select action.
async function shouldFocus(locator){
 assert.ok(await locator.evaluate(el=>el===document.activeElement),'recorded-call control lost keyboard focus');
}
async function focusCallPicker(page,picker){
 const before=page.getByRole('button',{name:'Delete capture',exact:true});
 await before.focus();await shouldFocus(before);
 await page.keyboard.press('Tab');await shouldFocus(picker);
}
async function selectFocusedCall(picker,value){
 await shouldFocus(picker);await picker.selectOption(value);
 assert.equal(await picker.inputValue(),value);await shouldFocus(picker);
}
test('Tools shows real recorded protocol and schema evidence without echoing payloads or inventing passing checks',{timeout:60000},async()=>{
 const server=await start(0);const base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[],outbound=[];
  await context.route('**/*',r=>{if(r.request().url().startsWith(base+'/'))return r.continue();outbound.push(r.request().url());return r.abort();});
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);await page.goto(base);
  const sentinel='FICTIONAL_PAYLOAD_NOT_FOR_EVIDENCE_PANEL';
  const lines=[{id:10,method:'tools/call',params:{name:'fictional_demo',arguments:{count:3}}},{id:10,result:{structuredContent:{count:sentinel}}},{id:1,method:'tools/list'},{id:1,result:{tools:[{name:'fictional_demo',inputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}}]}},{id:2,method:'tools/call',params:{name:'fictional_demo',arguments:{note:sentinel}}},{id:2,result:{structuredContent:{count:sentinel}}},{id:20,method:'tools/call',params:{name:'fictional_demo',arguments:{count:2}}},{method:'notifications/tools/list_changed'},{id:20,result:{structuredContent:{count:1}}},{id:3,method:'tools/call',params:{name:'fictional_demo'}},{id:3,error:{code:-1,message:sentinel}}].map(x=>JSON.stringify({jsonrpc:'2.0',...x})).join('\n');
  await page.locator('.top-actions button').click();const modal=page.getByRole('dialog',{name:'Import capture'});await modal.locator('#capture-text').fill(lines);await modal.locator('#capture-name').fill('Fictional evidence');const network=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');await modal.getByRole('button',{name:'Import capture',exact:true}).click();const actual=await (await network).json();assert.ok(Array.isArray(actual.inputReviews),'integrated worker must report explicit call reviews');await modal.waitFor({state:'hidden'});
  const trafficRows=page.locator('.traffic-table tbody tr');
  assert.equal(await trafficRows.nth(0).locator('.result-badge').textContent(),'schema unverified');
  assert.equal(await trafficRows.nth(2).locator('.result-badge').textContent(),'schema note');
  assert.equal(await trafficRows.nth(3).locator('.result-badge').textContent(),'schema unverified');
  await trafficRows.nth(0).click();const details=page.getByRole('dialog',{name:'Frame details'});
  assert.match(await details.innerText(),/OUTPUT REVIEW SKIPPED/);assert.doesNotMatch(await details.innerText(),/OUTPUT SCHEMA/);
  await details.getByRole('button',{name:'Close details'}).click();await details.waitFor({state:'hidden'});
  const nav=page.locator('nav .nav-item').filter({has:page.getByText('Tools',{exact:true})});await nav.click();
  const panel=page.getByRole('region',{name:'Recorded call evidence'});await panel.waitFor();const picker=panel.getByLabel('Recorded call',{exact:true});
  assert.deepEqual(await picker.locator('option').allTextContents(),['Frame 1','Frame 3','Frame 4','Frame 6']);assert.match(await panel.innerText(),/Result received/);assert.match(await panel.innerText(),/No prior definition/);await picker.selectOption('2');assert.match(await panel.innerText(),/Review note recorded/);assert.match(await panel.innerText(),/Does not match/);assert.ok(!(await panel.innerText()).includes(sentinel));assert.ok(!(await panel.innerText()).includes('fictional_demo'));assert.ok(!(await panel.innerText()).includes('Matches observed schema'));
  await focusCallPicker(page,picker);await selectFocusedCall(picker,'3');assert.match(await panel.innerText(),/Catalog changed/);assert.match(await panel.innerText(),/Matches observed schema/);await selectFocusedCall(picker,'5');assert.match(await panel.innerText(),/RPC error/);assert.match(await panel.innerText(),/No successful tool result/);
  const scoped=lines.split('\n').map(line=>{const m=JSON.parse(line);return JSON.stringify({...m,_meta:{server:'fictional-scope',dir:m.method&&m.id!==undefined?'send':'recv',ts:'2027-01-01T00:00:00Z'}});}).join('\n');
  await page.locator('.top-actions button').click();await modal.locator('#capture-format').selectOption('mcporter');await modal.locator('#capture-text').fill(scoped);await modal.locator('#capture-name').fill('Fictional scopes');await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.waitFor({state:'hidden'});
  await page.locator('.capture-list .capture-item').filter({hasText:'Fictional scopes / server-1 / send'}).click();await nav.click();await picker.selectOption('2');assert.match(await panel.innerText(),/Result received/);assert.match(await panel.innerText(),/Review note recorded/);assert.match(await panel.innerText(),/Does not match/);
  assert.ok(!(await panel.innerText()).includes(sentinel));
  await page.setViewportSize({width:360,height:800});assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('recorded-call picker is accessible across navigation, empty captures, and bounded large recordings',{timeout:90000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[],outbound=[];
  await context.route('**/*',r=>{if(r.request().url().startsWith(base+'/'))return r.continue();outbound.push(r.request().url());return r.abort();});
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);await page.goto(base);
  const modal=page.getByRole('dialog',{name:'Import capture'}),nav=page.getByRole('navigation',{name:'Main navigation'});
  const tools=nav.getByRole('button',{name:'Tools',exact:true});
  const panel=page.getByRole('region',{name:'Recorded call evidence'}),picker=panel.getByRole('combobox',{name:'Recorded call',exact:true});
  const position=panel.getByRole('status'),menu=page.getByRole('button',{name:'Open navigation'});

  const asJsonl=messages=>messages.map(message=>JSON.stringify({jsonrpc:'2.0',...message})).join('\n');
  async function importCapture(name,text){
   await page.locator('.top-actions button').click();
   await modal.locator('#capture-name').fill(name);await modal.locator('#capture-text').fill(text);
   const pending=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   const response=await pending,body=await response.json();assert.equal(response.status(),200,JSON.stringify(body).slice(0,120));await modal.waitFor({state:'hidden'});return body;
  }
  async function mobileSelect(target){
   await menu.focus();await menu.press('Enter');await target.waitFor();await target.focus();await target.press('Enter');
   await page.locator('.sidebar').waitFor({state:'hidden'});await shouldFocus(menu);
  }
  async function widthOkay(width){
   await page.setViewportSize({width,height:900});
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'panel must fit width '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page must fit width '+width);
   const rect=await picker.boundingBox();if(rect){assert.ok(rect.x>=0&&rect.x+rect.width<=width+1);if(width<=360)assert.ok(rect.height>=44);}
  }

  const catalog=JSON.stringify({tools:[{name:'fictional_empty',inputSchema:{type:'object'}}]});
  await importCapture('Fictional catalog only',catalog);await tools.focus();await tools.press('Enter');await shouldFocus(tools);
  await panel.waitFor();assert.match(await panel.innerText(),/No retained tool calls to review/);assert.equal(await picker.count(),0);
  const pending=asJsonl(Array.from({length:1000},(_,i)=>({id:i+1,method:'tools/call',params:{name:'fictional_pending',arguments:{}}})));
  const pendingActual=await importCapture('Fictional maximum calls',pending);
  assert.equal(pendingActual.frames.length,1000);
  assert.equal(pendingActual.inputReviews?.length,1000,'maximum capture must report all 1,000 explicit review records');
  await tools.focus();await tools.press('Enter');await shouldFocus(tools);
  assert.equal(await picker.locator('option').count(),1000);
  assert.match(await panel.innerText(),/Explicit request reviews: 1000 \/ 1000/);
  const cdp=await context.newCDPSession(page);
  const ax=(await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n=>!n.ignored);
  const combo=ax.find(n=>n.role?.value==='combobox'&&n.name?.value==='Recorded call');
  assert.ok(combo,'native label and combobox must survive in the accessibility tree');
  assert.match(combo.description?.value||'',/retained call frames \(skips included\)/);
  assert.ok(await picker.evaluate(el=>el.labels.length===1&&el.labels[0].textContent==='Recorded call'));
  assert.equal(await position.getAttribute('aria-atomic'),'true');
  assert.ok(ax.some(n=>n.role?.value==='status'&&n.properties?.some(p=>p.name==='live'&&p.value.value==='polite')),'accessible status is a polite live region');
  await focusCallPicker(page,picker);await selectFocusedCall(picker,'999');
  assert.match(await position.textContent(),/Call 1000 of 1000\. Frame 1000\. Protocol outcome: No matched response\./);
  assert.match(await position.textContent(),/Result content: Not evaluated/);
  await selectFocusedCall(picker,'0');assert.match(await position.textContent(),/Call 1 of 1000\. Frame 1\./);
  await selectFocusedCall(picker,'1');assert.match(await position.textContent(),/Call 2 of 1000\. Frame 2\./);
  assert.equal(await panel.locator('dl > div').count(),3,'only one selected call gets evidence cards');
  for(const width of [1280,360,320])await widthOkay(width);

  // The existing native mobile drawer owns focus restoration; schema selection must
  // reset on tab/capture boundaries, not retain an ordinal from the prior recording.
  await mobileSelect(nav.getByRole('button',{name:'Settings'}));assert.equal(await panel.count(),0);
  await mobileSelect(tools);await panel.waitFor();assert.equal(await picker.inputValue(),'0');
  // Compact navigation already verifies keyboard activation and focus restoration;
  // focus the native form control without assuming the desktop tab order.
  await picker.focus();await selectFocusedCall(picker,'999');
  await mobileSelect(page.locator('.capture-item').filter({hasText:'Fictional catalog only'}));await panel.waitFor();assert.equal(await picker.count(),0);
  await mobileSelect(page.locator('.capture-item').filter({hasText:'Fictional maximum calls'}));assert.equal(await picker.inputValue(),'0');

  // 499 matched requests with three missing output keys yield 1,497 notices.
  // Long review lists remain per-frame counts, not wall-of-text or false passes.
  await page.setViewportSize({width:1280,height:900});
  const marker='fictional_long_output_key';
  const burst=[{id:1,method:'tools/list'},{id:1,result:{tools:[{name:'fictional_burst',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{[marker+'_a']:{type:'integer'},[marker+'_b']:{type:'integer'},[marker+'_c']:{type:'integer'}},required:[marker+'_a',marker+'_b',marker+'_c']}}]}}];
  for(let i=0;i<499;i++){const id=i+2;burst.push({id,method:'tools/call',params:{name:'fictional_burst',arguments:{}}},{id,result:{structuredContent:{}}});}
  const notesActual=await importCapture('Fictional large output notes',asJsonl(burst));assert.equal(notesActual.resultIssues.length,1497);
  await tools.focus();await tools.press('Enter');await shouldFocus(tools);
  assert.equal(await picker.locator('option').count(),499);await focusCallPicker(page,picker);await selectFocusedCall(picker,'499');assert.match(await position.textContent(),/Call 499 of 499\. Frame 500\./);
  assert.match(await panel.innerText(),/3 recorded output review notes/);
  assert.ok(!(await panel.innerText()).includes(marker));assert.equal(await panel.locator('dl > div').count(),3);
  for(const width of [1280,360,320])await widthOkay(width);
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});