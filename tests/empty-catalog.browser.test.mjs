import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){
 const path=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed browser; no browser download is performed.');return path;
}
const request={jsonrpc:'2.0',id:1,method:'tools/list'};
const empty={jsonrpc:'2.0',id:1,result:{tools:[]}};
test('empty tool catalogs can be compared, absence cannot be pinned and paged empty evidence remains uncertain',{timeout:60000},async()=>{
 const server=await start(0);const base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});const blocked=[],errors=[];
  await context.route('**/*',route=>{const u=route.request().url();if(u.startsWith(base+'/')||u==='about:blank'||u.startsWith('blob:')||u.startsWith('data:'))return route.continue();blocked.push(u);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  async function importCapture(label,data){await page.locator('.top-actions button').click();const modal=page.getByRole('dialog',{name:'Import capture'});await modal.locator('#capture-name').fill(label);await modal.locator('#capture-text').fill(JSON.stringify(data));await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.waitFor({state:'hidden'});await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor({state:'visible'});}
  async function pin(){await nav('Tools').click();const button=page.getByRole('button',{name:'Pin snapshot'});assert.equal(await button.isEnabled(),true);await button.click();await page.getByRole('heading',{name:'Diff',exact:true}).waitFor({state:'visible'});}
  async function exportEvidence(observed,coverage){await page.getByRole('button',{name:'Preview export'}).click();const modal=page.getByRole('dialog',{name:'Preview redacted export'});const artifact=JSON.parse(await modal.locator('.export-preview').textContent());assert.equal(artifact.capture.surfaceObserved,observed);assert.equal(artifact.capture.surfaceCoverage,coverage);assert.equal(artifact.partial,false);assert.equal(artifact.frameCoverage,'all-retained');const dl=page.waitForEvent('download');await modal.getByRole('button',{name:'Download redacted JSON'}).click();assert.deepEqual(JSON.parse(await readFile(await (await dl).path(),'utf8')),artifact);}
  await page.goto(base);await importCapture('Before',{tools:[{name:'fixture',inputSchema:{type:'object'}}]});await pin();
  for(const [index,input] of [[],{tools:[]},{result:{tools:[]}},empty,[request,empty]].entries()){
   await importCapture('Empty '+index,input);await exportEvidence(true,'observed');await nav('Tools').click();assert.match(await page.locator('.content-panel').textContent(),/Observed empty tool catalog/);await pin();
  }
  await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:2});const diff=page.locator('.diff-results');assert.match(await diff.textContent(),/Tool removed/);assert.equal(await diff.locator('.change-mark.breaking').count(),1);assert.match(await diff.textContent(),/absence does not prove the full catalog/);
  await importCapture('Paged empty',{tools:[],nextCursor:'SYNTHETIC_ONLY'});await exportEvidence(true,'pagination-observed');await pin();await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:7});assert.match(await diff.textContent(),/removal unconfirmed/);assert.equal(await diff.locator('.change-mark.breaking').count(),0);
  for(const [index,input] of [[request],[{...request,method:'tools/call',params:{name:'fixture'}},{...empty,result:{content:[]}}]].entries()){
   await importCapture('Absent '+index,input);await exportEvidence(false,'unknown');await nav('Tools').click();assert.match(await page.locator('.content-panel').textContent(),/No tools\/list surface found/);assert.equal(await page.getByRole('button',{name:'Pin snapshot'}).isDisabled(),true);await nav('Diff').click();for(const button of await page.getByRole('button',{name:'Pin snapshot'}).all())assert.equal(await button.isDisabled(),true);
  }
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
