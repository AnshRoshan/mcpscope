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
const nameA='[REDACTED]'+'Recording'.repeat(16)+'XXXXA',nameB=nameA.slice(0,-1)+'B';
const rawA=nameA.slice(0,159)+'A',rawB=nameB.slice(0,159)+'B';
const longTool='read_'+'q'.repeat(140);
const tool=(name,required=false)=>({name,inputSchema:required?{type:'object',properties:{q:{type:'string'}},required:['q']}:{type:'object'}});
const artifact=(name,after)=>JSON.stringify({format:'mcpscope/capture-1',partial:false,frameCoverage:'all-retained',capture:{name,createdAt:'2027-01-01T00:00:00.000Z',frameCount:0,tools:[tool(longTool,after),tool(after?'after_only':'before_only'),tool('[REDACTED]')],surfaceObserved:true,surfaceCoverage:'observed'},frames:[]});
async function fits(locator,label){
 const dimensions=await locator.evaluate(el=>({w:el.clientWidth,h:el.clientHeight,sw:el.scrollWidth,sh:el.scrollHeight}));
 assert.ok(dimensions.sw<=dimensions.w+1&&dimensions.sh<=dimensions.h+1,label+' clipped: '+JSON.stringify(dimensions));
}
test('real saved surface UI retains full 160-character labels, bounds long diff rows and labels copied independent evidence',{timeout:60000},async()=>{
 assert.equal(rawA.length,160);assert.equal(rawB.length,160);assert.notEqual(rawA,rawB);
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  // Record requested Markdown in a synthetic clipboard implementation; OS clipboard is untouched.
  await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText(value){globalThis.requestedMarkdown=value;return Promise.resolve();}}}));
  const page=await context.newPage(),errors=[],outbound=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(base+'/'))return r.continue();outbound.push(url);return r.abort()});
  page.setDefaultTimeout(8000);
  for(const width of [360,1280]){
   await page.setViewportSize({width,height:844});await page.goto(base);
   if(width===360){await page.getByRole('button',{name:'Open navigation'}).focus();await page.keyboard.press('Enter');}
   const diffNav=page.locator('nav .nav-item').filter({has:page.getByText('Diff',{exact:true})});
   await diffNav.focus();await page.keyboard.press('Enter');
   await page.getByRole('heading',{name:'Diff',exact:true}).waitFor();
   const picker=page.getByLabel('Load saved capture surface');
   for(const [n,name,changed] of [[1,rawA,false],[2,rawB,true]]){
    await picker.focus();
    await picker.setInputFiles({name:'fictional.json',mimeType:'application/json',buffer:Buffer.from(artifact(name,changed))});
    await page.getByText(n+' snapshots in workspace',{exact:true}).waitFor();
    await page.waitForFunction(()=>document.activeElement===document.querySelector('input[aria-label="Load saved capture surface"]'));
   }
   const first=page.locator('#diff-a'),second=page.locator('#diff-b');
   await first.focus();assert.equal(await first.evaluate(el=>el===document.activeElement),true);
    await first.selectOption({index:1});
   assert.notEqual(await first.inputValue(),'');
   await second.focus();assert.equal(await second.evaluate(el=>el===document.activeElement),true);
    await second.selectOption({index:2});
   assert.notEqual(await second.inputValue(),'');assert.notEqual(await first.inputValue(),await second.inputValue());
   const beforeLabel=page.getByLabel('Before selected snapshot'),afterLabel=page.getByLabel('After selected snapshot');
   assert.equal(await beforeLabel.textContent(),'Before: '+rawA);
   assert.equal(await afterLabel.textContent(),'After: '+rawB);
   await fits(beforeLabel,'before full label');await fits(afterLabel,'after full label');
   const diff=page.locator('.diff-results');
   await fits(diff,'comparison result panel');
   for(const row of await diff.locator('.change-row').all()){
    await fits(row,'result row');await fits(row.locator('strong'),'long tool label');await fits(row.locator('span').nth(1),'precise observation detail');
   }
   const result=await diff.textContent();
   assert.match(result,/Unconfirmed independent observation: inputSchema.q became required\. Same-server change not established\./);
   assert.match(result,/removal unconfirmed/);assert.match(result,/addition unconfirmed/);
   assert.match(result,/Masked tool identities not compared.*indeterminate/);
   assert.match(result,/0 potentially breaking/);assert.doesNotMatch(result,/Tool removed|Tool added/);
   const copy=diff.getByRole('button',{name:'Copy Markdown'});
   await copy.focus();await page.keyboard.press('Enter');
   await diff.getByRole('status').waitFor();
   const markdown=await page.evaluate(()=>globalThis.requestedMarkdown);
   assert.ok(markdown.includes(rawA)&&markdown.includes(rawB));
   assert.match(markdown,/Unconfirmed independent observation: inputSchema.q became required\. Same-server change not established\./);
   assert.match(markdown,/removal unconfirmed/);assert.match(markdown,/addition unconfirmed/);
   assert.match(markdown,/Masked tool identities not compared.*indeterminate/);
   assert.doesNotMatch(markdown,/\[POTENTIALLY BREAKING\]|Tool removed|Tool added/);
   // A real invalid artifact retains the selected snapshots and restores picker keyboard focus.
   await picker.focus();await picker.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"format":"wrong"}')});
   const alert=page.getByRole('alert');await alert.waitFor();
   assert.match(await alert.textContent(),/Saved capture surface could not be loaded/);
   await page.waitForFunction(()=>document.activeElement===document.querySelector('input[aria-label="Load saved capture surface"]'));
   assert.equal(await page.locator('#diff-a option').count(),3);
   assert.equal(await beforeLabel.textContent(),'Before: '+rawA);assert.equal(await afterLabel.textContent(),'After: '+rawB);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
});
