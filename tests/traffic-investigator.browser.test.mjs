import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p)); if(!path)throw Error('Set CHROME_PATH to a local Chromium browser.');return path;
}
const messages=[];
function pair(id,tool,ms,reply,secret){
 const message={jsonrpc:'2.0',id,method:'tools/call',params:{name:tool,arguments:secret?{access_token:secret}:{}}};
 const origin=Date.UTC(2027,0,1,0,0,0)+id*1000;
 messages.push({timestamp:new Date(origin).toISOString(),message});
 if(reply)messages.push({timestamp:new Date(origin+ms).toISOString(),message:{jsonrpc:'2.0',id,...reply}});
}
pair(1,'read_record',0,{result:{content:[]}},'FIXTURE_PRIVATE_VALUE_FOR_TEST');
pair(2,'write_record',80,{error:{code:-32602,message:'Fictional failure'}});
pair(3,'read_record',80,{result:{isError:true,content:[]}});
pair(4,'read_record',0,null);
messages.push({message:{jsonrpc:'2.0',method:'notifications/fixture'}});
const fixture=messages.map(x=>JSON.stringify(x)).join('\n');

test('real worker to Traffic investigator: filter, order, inspect, export unchanged and reset per capture on desktop/mobile',{timeout:90000},async()=>{
 const app=await start(0),base='http://127.0.0.1:'+app.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,360]){
   const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'}),outbound=[],errors=[],posts=[];
   await context.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(base+'/')){outbound.push(u);return r.abort();}if(r.request().method()==='POST')posts.push(new URL(u).pathname);return r.continue();});
   const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);
   const importCapture=async(name,input)=>{
    await page.locator('.top-actions button').click();const modal=page.getByRole('dialog',{name:'Import capture'});
    await modal.locator('#capture-name').fill(name);await modal.locator('#capture-text').fill(input);
    await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.waitFor({state:'hidden'});
   };
   await importCapture('Synthetic traffic',fixture);
   const rows=page.locator('.traffic-table tbody tr');
   const ids=async()=>await rows.locator('td:first-child').allTextContents();
   assert.deepEqual(await ids(),['001','002','003','004','005']);
   const toggle=page.locator('.traffic-facets summary');await toggle.focus();await page.keyboard.press('Enter');
   assert.equal(await toggle.evaluate(x=>x.parentElement.open),true);
   await page.keyboard.press('Tab');const status=page.getByLabel('Status',{exact:true});
   assert.equal(await status.evaluate(x=>x===document.activeElement),true);
   const tool=page.getByLabel('Tool or target'),timing=page.getByLabel('Timing evidence'),order=page.getByLabel('Row order'),search=page.getByLabel('Filter traffic');
   await order.selectOption('fastest');assert.deepEqual(await ids(),['001','002','003','004','005']);
   await order.selectOption('slowest');assert.deepEqual(await ids(),['002','003','001','004','005']);
   await status.selectOption('error');assert.deepEqual(await ids(),['002']);
   await status.selectOption('tool error');assert.deepEqual(await ids(),['003']);
   await status.selectOption('');await tool.selectOption({label:'read_record'});await search.fill('method:tools/call');await timing.selectOption('minimum');
   const min=page.getByLabel('Minimum milliseconds');await min.fill('80');assert.deepEqual(await ids(),['003']);
   // Details always refer to the retained frame by identity, not its visible index.
   await rows.first().focus();await page.keyboard.press('Enter');const details=page.getByRole('dialog',{name:'Frame details'});await details.waitFor();
   assert.match(await details.innerText(),/FRAME 003/);await page.keyboard.press('Escape');await details.waitFor({state:'hidden'});
   // Filtered display does not truncate the reviewed/exported artifact or reorder original ordinals.
   await page.getByRole('button',{name:'Preview export'}).click();const preview=page.getByRole('dialog',{name:'Preview redacted export'});
   const raw=await preview.locator('.export-preview').textContent(),exported=JSON.parse(raw);
   assert.equal(exported.frameCoverage,'all-retained');assert.deepEqual(exported.frames.map(f=>f.ordinal),[0,1,2,3,4]);
   assert.deepEqual(exported.frames.map(f=>f.durationMs),[0,80,80,null,null]);assert.ok(!raw.includes('FIXTURE_PRIVATE_VALUE_FOR_TEST'));
   await preview.getByRole('button',{name:'Close export'}).click();
   await min.fill('-1');assert.equal(await min.getAttribute('aria-invalid'),'true');assert.equal(await rows.count(),0);
   await page.getByRole('button',{name:'Clear filter',exact:true}).click();assert.equal(await rows.count(),5);
   await timing.selectOption('missing');assert.deepEqual(await ids(),['004','005']);await tool.selectOption({label:'read_record'});assert.deepEqual(await ids(),['004']);
   const bounds=await page.locator('.traffic-facets').evaluate(el=>({w:el.clientWidth,sw:el.scrollWidth}));
   assert.ok(bounds.sw<=bounds.w+1,'controls must fit the section even at 360px');
   await importCapture('Different capture',JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'}));
   assert.deepEqual(await ids(),['001']);await page.locator('.traffic-facets summary').click();
   assert.equal(await timing.inputValue(),'all');assert.equal(await tool.inputValue(),'');assert.equal(await order.inputValue(),'recorded');assert.equal(await search.inputValue(),'');
   assert.deepEqual(posts,['/api/capture','/api/capture']);assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
   await context.close();
  }
 }finally{if(browser)await browser.close();app.closeAllConnections();await new Promise(r=>app.close(r));}
});
