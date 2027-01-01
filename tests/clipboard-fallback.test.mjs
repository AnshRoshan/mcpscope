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
test('clipboard rejection is announced inline and preserves exact manually selectable payloads and Markdown',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  // Exercise actual UI promise-handling without writing to or reading the OS clipboard.
  await context.addInitScript(()=>{
   globalThis.clipboardMode='deny';globalThis.clipboardAttempts=[];
   Object.defineProperty(navigator,'clipboard',{configurable:true,get:()=>globalThis.clipboardMode==='missing'?undefined:{writeText(value){
    globalThis.clipboardAttempts.push(value);
    if(globalThis.clipboardMode==='deny')return Promise.reject(new DOMException('Denied','NotAllowedError'));
    if(globalThis.clipboardMode==='defer')return new Promise((_,reject)=>{globalThis.rejectCopy=()=>reject(new DOMException('Denied','NotAllowedError'));});
    return Promise.resolve();
   }}});
  });
  const page=await context.newPage();
  const outbound=[],errors=[];
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/'))return route.continue();outbound.push(url);return route.abort();});
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  async function importCapture(name,text){
   await page.locator('.top-actions button').click();
   const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.locator('#capture-name').fill(name);
   await modal.locator('#capture-text').fill(text);
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   await modal.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
  }
  const captured=[
   {jsonrpc:'2.0',id:1,method:'tools/list'},
   {jsonrpc:'2.0',id:1,result:{tools:[{name:'read_email',inputSchema:{type:'object'}}]}},
   {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_email',arguments:{access_token:'SYNTHETIC_CLIPBOARD_NOT_REAL'}}},
   {jsonrpc:'2.0',id:2,result:{structuredContent:{found:true}}}
  ].map(JSON.stringify).join('\n');
  await importCapture('Before fixture',captured);
  await page.locator('.traffic-table tbody tr').filter({hasText:'tools/call'}).click();
  const drawer=page.getByRole('dialog',{name:'Frame details'});
  await drawer.getByRole('button',{name:'Request',exact:true}).click();
  const displayed=await drawer.locator('pre.json-view').textContent();
  assert.ok(displayed.includes('[REDACTED]'));
  assert.ok(!displayed.includes('SYNTHETIC_CLIPBOARD_NOT_REAL'));
  const copy=drawer.getByRole('button',{name:'Copy',exact:true});
  await copy.focus();await page.keyboard.press('Enter');
  const alert=drawer.getByRole('alert');await alert.waitFor();
  assert.match(await alert.textContent(),/Clipboard unavailable/);
  const manual=drawer.getByRole('textbox',{name:'Redacted payload for manual copying'});
  assert.equal(await manual.inputValue(),displayed);
  assert.equal(await page.evaluate(()=>globalThis.clipboardAttempts.at(-1)),displayed);
  await page.keyboard.press('Tab');
  assert.ok(await manual.evaluate(el=>document.activeElement===el&&el.readOnly&&el.selectionStart===0&&el.selectionEnd===el.value.length),'Tab opens selected read-only fallback');
  assert.equal(await drawer.getByRole('status').count(),0,'failed copy never announces success');

  await page.evaluate(()=>{globalThis.clipboardMode='ok'});
  await copy.click();
  await drawer.getByRole('status').waitFor();
  assert.match(await drawer.getByRole('status').textContent(),/Payload copied/);
  assert.equal(await manual.count(),0);
  assert.equal(await alert.count(),0);

  // A pending failure for the request must not show on a different response payload.
  await page.evaluate(()=>{globalThis.clipboardMode='defer'});
  await copy.click();await page.waitForFunction(()=>typeof globalThis.rejectCopy==='function');
  await drawer.getByRole('button',{name:'Response',exact:true}).click();
  await page.evaluate(()=>globalThis.rejectCopy());
  await drawer.locator('pre.json-view').waitFor();
  assert.equal(await alert.count(),0);
  assert.ok((await drawer.locator('pre.json-view').textContent()).includes('found'));
  await drawer.getByRole('button',{name:'Close details'}).click();

  await page.getByRole('button',{name:'Tools',exact:true}).click();
  await page.getByRole('button',{name:'Pin snapshot'}).click();
  await page.getByRole('heading',{name:'Diff',exact:true}).waitFor();
  await importCapture('After fixture',JSON.stringify({tools:[{name:'read_email',inputSchema:{type:'object',properties:{q:{type:'string'}},required:['q']}}]}));
  await page.getByRole('button',{name:'Tools',exact:true}).click();
  await page.getByRole('button',{name:'Pin snapshot'}).click();
  await page.locator('#diff-a').selectOption({index:1});
  await page.locator('#diff-b').selectOption({index:2});

  await page.evaluate(()=>{globalThis.clipboardMode='deny'});
  const diff=page.locator('.diff-results');
  const copyDiff=diff.getByRole('button',{name:'Copy Markdown'});
  await copyDiff.focus();await page.keyboard.press('Enter');
  await diff.getByRole('alert').waitFor();
  const markdown=diff.getByRole('textbox',{name:'Markdown diff for manual copying'});
  const value=await markdown.inputValue();
  assert.match(value,/# MCP surface diff: Before fixture/);
  assert.match(value,/inputSchema.q became required/);
  assert.equal(await page.evaluate(()=>globalThis.clipboardAttempts.at(-1)),value);
  await page.keyboard.press('Tab');
  assert.ok(await markdown.evaluate(el=>document.activeElement===el&&el.readOnly&&el.selectionStart===0&&el.selectionEnd===el.value.length));
  await page.evaluate(()=>{globalThis.clipboardMode='missing'});
  await copyDiff.click();await diff.getByRole('alert').waitFor();
  assert.equal(await markdown.inputValue(),value,'missing Clipboard API has same safe fallback');
  await page.evaluate(()=>{globalThis.clipboardMode='ok'});
  await copyDiff.click();await diff.getByRole('status').waitFor();
  assert.match(await diff.getByRole('status').textContent(),/Diff copied/);
  assert.equal(await diff.getByRole('alert').count(),0);
  assert.equal(await markdown.count(),0);
  assert.deepEqual(errors,[],'no uncaught promise failures');
  assert.deepEqual(outbound,[],'clipboard interactions must not contact external peers');
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
