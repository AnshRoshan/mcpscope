import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
import {VERSION} from '../tools/engine.mjs';
function browserPath(){
 const paths=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=paths.find(p=>p&&existsSync(p));if(!path)throw Error('Set CHROME_PATH to an installed Chromium browser.');return path;
}
const projection=(overrides={})=>({schemaVersion:1,rulesVersion:VERSION,score:7,fingerprints:['a'.repeat(16)],truncated:false,...overrides});
const canary='SYNTHETIC_BASELINE_PRIVATE_CANARY';const bytes=Buffer.from(JSON.stringify({fictional:canary}));
const file=(buffer=bytes,name='private-fixture-filename.json')=>({name,mimeType:'application/json',buffer});

test('saved baseline is a bounded explicit import with projected state, version checks, safe replacement and clearing',{timeout:60000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));
  let requests=0,reply={status:200,value:projection()},waitForRelease;
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/'))return route.continue();external.push(url);return route.abort();});
  await page.route('**/api/config-baseline',async route=>{
   requests++;const request=route.request();assert.equal(request.method(),'POST');assert.match(request.headers()['content-type'],/^application\/json/);assert.deepEqual(request.postDataBuffer(),bytes,'raw selected bytes must be retained only for the request');
   const chosen=reply;if(waitForRelease){const gate=waitForRelease;waitForRelease=undefined;gate.arrive();await gate.promise;}
   try{await route.fulfill({status:chosen.status,contentType:'application/json',body:JSON.stringify(chosen.value)});}catch{/* superseded request may be aborted */}
  });
  page.setDefaultTimeout(8000);await page.goto(base);
  const panel=page.getByRole('region',{name:'Saved comparison baseline'});const picker=panel.getByLabel('Load saved baseline');const status=panel.getByRole('status');const clear=panel.getByRole('button',{name:'Clear baseline'});const selected=panel.getByText('Baseline rule fingerprints',{exact:true}).locator('..');
  const baselineReady=()=>selected.waitFor();
  assert.match(await panel.textContent(),/No baseline loaded/);assert.ok(await clear.isDisabled());
  await picker.setInputFiles(file());await baselineReady();assert.equal(requests,1);assert.match(await status.textContent(),/Saved baseline loaded/);assert.match(await panel.textContent(),/Run a static review/);assert.equal(await picker.inputValue(),'');assert.ok(!(await page.locator('body').innerText()).includes(canary));assert.ok(!(await page.locator('body').innerText()).includes('private-fixture-filename.json'));
  // Browser rejects size just over the limit and invalid UTF-8 before network; preserve the prior valid baseline.
  await picker.setInputFiles(file(Buffer.alloc(1024*1024+1,32)));await panel.getByRole('alert').waitFor();assert.match(await panel.getByRole('alert').textContent(),/1 MiB.*Previous baseline retained/);assert.equal(requests,1);
  await picker.setInputFiles(file(Buffer.from([0xc3])));await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.querySelector('[role=alert]')?.textContent.includes('valid UTF-8'));assert.match(await panel.getByRole('alert').textContent(),/valid UTF-8.*Previous baseline retained/);assert.equal(requests,1);
  // Malformed success projection and server error cannot replace prior summary or echo server body.
  reply={status:200,value:projection({raw:canary})};await picker.setInputFiles(file());await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.querySelector('[role=alert]')?.textContent.includes('response is invalid'));assert.match(await panel.getByRole('alert').textContent(),/Previous baseline retained/);assert.equal(requests,2);
  reply={status:400,value:{error:canary}};await picker.setInputFiles(file());await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.querySelector('[role=alert]')?.textContent.includes('incompatible'));assert.ok(!(await panel.innerText()).includes(canary));assert.equal(requests,3);
  // Real current review is untouched and compatible baseline comparison appears.
  await page.getByRole('button',{name:'Load fictional example'}).click();await page.getByRole('button',{name:'Run static review'}).click();await page.getByRole('heading',{name:'Configuration drift since baseline'}).waitFor();assert.match(await page.getByText('Resolved rule fingerprints',{exact:true}).locator('..').innerText(),/1/);
  await page.getByRole('button',{name:'Preview redacted report'}).click();const preview=page.getByRole('region',{name:'Review results'}).getByLabel('Exact redacted JSON');await preview.waitFor();const current=JSON.parse(await preview.textContent());assert.ok(Array.isArray(current.findings));assert.ok(!JSON.stringify(current).includes('a'.repeat(16)));assert.ok(!JSON.stringify(current).includes(canary));
  // Versions must match before calculating drift, even if a server returned otherwise valid projection.
  reply={status:200,value:projection({rulesVersion:'9.9.9'})};await picker.setInputFiles(file());await page.getByRole('heading',{name:'Configuration drift unavailable'}).waitFor();assert.equal(await page.getByText('Resolved rule fingerprints',{exact:true}).count(),0);
  // Truncated imported baseline explicitly marks comparison incomplete.
  const many=Array.from({length:500},(_,i)=>i.toString(16).padStart(16,'0'));reply={status:200,value:projection({fingerprints:many,truncated:true})};await picker.setInputFiles(file());await page.getByRole('heading',{name:'Configuration drift since baseline'}).waitFor();assert.match(await panel.innerText(),/Baseline coverage was truncated/);assert.match(await selected.innerText(),/500/);
  // A delayed earlier selection cannot overwrite a later valid selection.
  let firstArrive,firstRelease;const firstArrived=new Promise(r=>firstArrive=r),firstGate=new Promise(r=>firstRelease=r);waitForRelease={arrive:firstArrive,promise:firstGate};reply={status:200,value:projection({score:23,fingerprints:['b'.repeat(16)]})};await picker.setInputFiles(file());await firstArrived;
  reply={status:200,value:projection({score:42,fingerprints:['c'.repeat(16),'d'.repeat(16)]})};await picker.setInputFiles(file());await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.textContent.includes('42/100'));firstRelease();assert.match(await selected.innerText(),/2/);assert.match(await panel.innerText(),/42\/100/);
  // Delayed response cannot overwrite a cleared baseline.
  let arrive,release;const arrived=new Promise(r=>arrive=r),gate=new Promise(r=>release=r);waitForRelease={arrive,promise:gate};reply={status:200,value:projection()};await picker.setInputFiles(file());await arrived;assert.match(await status.textContent(),/Loading saved baseline/);await clear.click();release();await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.textContent.includes('Baseline cleared'));assert.equal(await selected.count(),0);assert.match(await panel.innerText(),/No baseline loaded/);
  // Pinning a current report still projects it and clearing the configuration removes both.
  await page.getByRole('button',{name:'Pin as baseline'}).click();await baselineReady();assert.match(await status.textContent(),/pinned as baseline/);await page.getByRole('button',{name:'Clear configuration review'}).click();assert.equal(await selected.count(),0);assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);
  await page.reload();assert.match(await panel.innerText(),/No baseline loaded/);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.deepEqual(await context.cookies(),[]);
  await page.setViewportSize({width:360,height:844});assert.ok(await picker.isEnabled());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
