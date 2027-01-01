import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const paths=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=paths.find(p=>p&&existsSync(p));if(!path)throw Error('Set CHROME_PATH to a local Chromium browser.');return path;
}
const simple=()=>({type:'object'});
function fixture(){
 const tools=Array.from({length:1000},(_,i)=>({name:'fictional_entry_'+String(i+1).padStart(4,'0'),inputSchema:simple(),outputSchema:simple()}));
 const rawA='sk-SYNTHETIC_CATALOG_PRIVATE_ALPHA_123456',rawB='sk-SYNTHETIC_CATALOG_PRIVATE_BRAVO_654321';
 const longName='fictional_long_evidence_'+ 'x'.repeat(220);
 tools[0]={name:'fictional_duplicate',inputSchema:simple(),outputSchema:simple()};
 tools[15]={name:'[REDACTED KEY 2]',inputSchema:simple(),outputSchema:simple()};
 tools[20]={name:rawA,inputSchema:simple(),outputSchema:simple()};
 tools[37]={name:''};
 tools[44]={name:'fictional_missing_input',outputSchema:simple()};
 tools[59]={name:longName,description:'Fictional long description '+'z'.repeat(280),inputSchema:{type:'object',properties:{['field_'+ 'y'.repeat(200)]:{type:'string'}}},outputSchema:simple()};
 tools[75]={name:'fictional_missing_optional_output',inputSchema:simple()};
 tools[500]={name:'fictional_duplicate',outputSchema:{type:'fictional-invalid-type'}};
 tools[700]={name:'read_[REDACTED KEY 3]_fixture',inputSchema:simple(),outputSchema:simple()};
 tools[900]={name:rawB,inputSchema:simple(),outputSchema:simple()};
 tools[999]={name:'fictional_final',inputSchema:{type:'object',properties:{last:{type:'integer'}}},outputSchema:simple()};
 const messages=[
  {id:1,method:'tools/list'},{id:1,result:{tools:tools.slice(0,500),nextCursor:'fictional-next-page'}},
  {id:2,method:'tools/list'},{id:2,result:{tools:tools.slice(500)}},
 ];
 return {messages,rawA,rawB,longName};
}

test('actual 1000-entry historical catalog has bounded navigation, precise notes and preserved observation details',{timeout:90000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',reducedMotion:'reduce'}),outbound=[],errors=[],posts=[];
  await context.route('**/*',route=>{const url=route.request().url();if(!url.startsWith(base+'/')){outbound.push(url);return route.abort();}if(route.request().method()==='POST')posts.push(new URL(url).pathname);return route.continue();});
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  const nav=name=>page.getByRole('navigation',{name:'Main navigation'}).getByRole('button').filter({has:page.getByText(name,{exact:true})});
  const modal=page.getByRole('dialog',{name:'Import capture'}),catalog=page.getByRole('region',{name:'Tool surface'}),rows=catalog.locator('.tool-item');
  const search=catalog.getByRole('searchbox',{name:'Search unmasked names'}),filter=catalog.getByRole('combobox',{name:'Definition filter'}),pagePicker=catalog.getByRole('combobox',{name:'Catalog page'}),clear=catalog.getByRole('button',{name:'Clear catalog view'});
  const status=catalog.getByRole('status');
  const rowNumbers=()=>rows.evaluateAll(items=>items.map(item=>Number(item.dataset.definition)));
  const focused=async locator=>assert.ok(await locator.evaluate(el=>el===document.activeElement),'catalog keyboard focus lost');
  async function load(name,messages){
   await page.locator('.top-actions button').click();await modal.locator('#capture-name').fill(name);
   await modal.locator('#capture-text').fill(JSON.stringify(messages.map(message=>({jsonrpc:'2.0',...message}))));
   const pending=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   const response=await pending;assert.equal(response.status(),200);const capture=await response.json();await modal.waitFor({state:'hidden'});await nav('Tools').click();return capture;
  }
  async function setFilter(value,expected){
   await filter.focus();await filter.selectOption(value);await focused(filter);
   assert.equal(await filter.inputValue(),value);assert.deepEqual(await rowNumbers(),expected);
   assert.match(await catalog.locator('.section-bar').innerText(),/1000 retained definitions.+9 inspection notes/);
  }
  async function openDefinition(n){
   const target=catalog.locator('.tool-item[data-definition="'+n+'"]');
   await target.locator('summary').focus();await page.keyboard.press('Enter');
   assert.ok(await target.evaluate(el=>el.open));await focused(target.locator('summary'));
   return target;
  }
  const input=fixture(),capture=await load('Fictional historical catalog',input.messages);
  assert.equal(capture.tools.length,1000);assert.equal(capture.frames.length,2);assert.equal(capture.surfaceCoverage,'pagination-observed');
  assert.equal(capture.inspection.violations.length,9);
  assert.doesNotMatch(JSON.stringify(capture),/SYNTHETIC_CATALOG_PRIVATE/);
  assert.match(await catalog.innerText(),/Pagination observed; a complete tool catalog is not established/);
  assert.deepEqual(await rowNumbers(),Array.from({length:25},(_,i)=>i+1));assert.equal(await catalog.locator('.tool-expanded').count(),0);
  assert.deepEqual(await filter.locator('option').allTextContents(),['All retained entries (1000)','Single unmasked name (993)','Repeated unmasked name (2)','Masked name (4)','Unnamed entry (1)','Input schema absent (3)','Output schema absent (2)','Definition inspection notes (6)']);
  // Tab reaches each labelled control without assuming native option-popup keystrokes.
  await search.focus();await page.keyboard.press('Tab');await focused(filter);
  await page.keyboard.press('Tab');await focused(clear);
  assert.match(await status.innerText(),/Showing 1–25 of 1000 matching entries.+Page 1 of 40/);
  await pagePicker.focus();await pagePicker.selectOption('40');await focused(pagePicker);
  assert.deepEqual(await rowNumbers(),Array.from({length:25},(_,i)=>976+i));
  assert.match(await status.innerText(),/Showing 976–1000.+Page 40 of 40/);
  const next=catalog.getByRole('button',{name:'Next page'});await next.focus();await page.keyboard.press('Enter');await focused(next);assert.equal(await pagePicker.inputValue(),'40');
  const previous=catalog.getByRole('button',{name:'Previous page'});await previous.focus();await page.keyboard.press('Enter');await focused(previous);assert.equal(await pagePicker.inputValue(),'39');

  await setFilter('repeated',[1,501]);
  const first=await openDefinition(1);assert.deepEqual(await first.locator('.violation code').allTextContents(),['/tools/0/name']);
  assert.equal(await first.locator('.catalog-note-count').textContent(),'1 note');
  const later=await openDefinition(501);
  assert.deepEqual(await later.locator('.violation code').allTextContents(),['/tools/500/name','/tools/500/inputSchema','/tools/500/outputSchema']);
  assert.deepEqual(JSON.parse(await later.locator('.schema-grid pre').nth(1).textContent()),capture.tools[500].outputSchema);
  assert.equal(await catalog.locator('.tool-expanded').count(),1,'only selected evidence is rendered');
  await setFilter('masked',[16,21,701,901]);assert.equal(await catalog.locator('.tool-expanded').count(),0);
  assert.match(await catalog.innerText(),/Selected definition #501 is outside this view/);
  assert.deepEqual(await rows.locator('.tool-main strong').allTextContents(),Array(4).fill('Masked name (identity unknown)'));
  assert.doesNotMatch(await catalog.innerText(),/SYNTHETIC_CATALOG_PRIVATE|\[REDACTED KEY/);
  await setFilter('repeated',[1,501]);
  assert.ok(await catalog.locator('.tool-item[data-definition="501"]').evaluate(el=>el.open),'selected original entry details reopen');
  assert.deepEqual(await catalog.locator('.tool-item[data-definition="501"] .violation code').allTextContents(),['/tools/500/name','/tools/500/inputSchema','/tools/500/outputSchema']);
  await setFilter('missing-input',[38,45,501]);
  await setFilter('missing-output',[38,76]);
  assert.equal(await catalog.locator('.tool-item[data-definition="76"] .catalog-note-count').textContent(),'No notes reported');
  assert.match(await catalog.locator('.tool-item[data-definition="76"]').innerText(),/Output schema absent \(optional\)/);
  await setFilter('notes',[1,21,38,45,501,901]);
  await setFilter('repeated',[1,501]);await search.fill('fictional_final');assert.equal(await rows.count(),0);
  assert.match(await status.innerText(),/No matching definitions · 1000 retained/);
  await clear.focus();await page.keyboard.press('Enter');await focused(clear);assert.equal(await clear.getAttribute('aria-disabled'),'true');
  assert.equal(await filter.inputValue(),'all');assert.equal(await search.inputValue(),'');assert.equal(await rows.count(),25);
  await search.fill('FICTIONAL_LONG_EVIDENCE');assert.deepEqual(await rowNumbers(),[60]);
  const long=await openDefinition(60);assert.deepEqual(JSON.parse(await long.locator('.schema-grid pre').first().textContent()),capture.tools[59].inputSchema);
  for(const width of [1280,360,320]){
   await page.setViewportSize({width,height:900});
   assert.ok(await catalog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'catalog must fit '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page must fit '+width);
   for(const control of [search,filter,clear]){const rect=await control.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=width+1);if(width<=360)assert.ok(rect.height>=44);}
  }
  await page.setViewportSize({width:1280,height:900});
  await search.fill(input.rawA);assert.equal(await rows.count(),0,'raw masked label cannot be found by name search');
  await search.fill('read_[redacted key 3]');assert.equal(await rows.count(),0,'masked marker labels are deliberately excluded from name search');
  await clear.click();await setFilter('masked',[16,21,701,901]);
  // Export remains the complete original observation set, not the visible four entries.
  await nav('Traffic').click();await page.getByRole('button',{name:'Preview export'}).click();
  const exportDialog=page.getByRole('dialog',{name:'Preview redacted export'}),exported=JSON.parse(await exportDialog.getByLabel('Exact redacted JSON').textContent());
  assert.deepEqual(exported.capture.tools,capture.tools);assert.deepEqual(exported.inspection.violations,capture.inspection.violations);assert.equal(exported.frames.length,2);
  assert.doesNotMatch(JSON.stringify(exported),/SYNTHETIC_CATALOG_PRIVATE/);await exportDialog.getByRole('button',{name:'Close export'}).click();
  await nav('Tools').click();await setFilter('masked',[16,21,701,901]);
  await load('Fictional fresh catalog',[{id:1,method:'tools/list'},{id:1,result:{tools:[{name:'fictional_fresh',inputSchema:simple()}]}}]);
  assert.equal(await filter.inputValue(),'all');assert.equal(await search.inputValue(),'');assert.deepEqual(await rowNumbers(),[1]);assert.equal(await catalog.locator('.tool-expanded').count(),0);assert.equal(await page.getByRole('region',{name:'Recorded call evidence'}).count(),1);
  await page.locator('.capture-item').filter({hasText:'Fictional historical catalog'}).click();
  assert.equal(await filter.inputValue(),'all');assert.equal(await search.inputValue(),'');assert.equal(await rows.count(),25);assert.equal(await catalog.locator('.tool-expanded').count(),0);assert.equal(await page.getByRole('region',{name:'Recorded call evidence'}).count(),1);
  assert.deepEqual(posts,['/api/capture','/api/capture']);assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});