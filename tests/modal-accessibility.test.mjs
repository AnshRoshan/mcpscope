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
async function focused(page,locator){
 await locator.waitFor({state:'visible'});
 assert.ok(await locator.evaluate(node=>node===document.activeElement),'Expected keyboard focus: '+await locator.getAttribute('aria-label'));
}
async function insideModal(page,dialog){
 assert.ok(await dialog.evaluate(el=>el.matches(':modal')));
 assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
}
test('keyboard modal workflows on desktop and mobile, including focus return and background inertness',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const cdp=await context.newCDPSession(page);
  for(const width of [1280,360]){
   await page.setViewportSize({width,height:844});await page.goto(base);
   const opener=page.locator('.top-actions button');
   await opener.focus();await page.keyboard.press('Enter');
   const imp=page.getByRole('dialog',{name:'Import capture'});
   await focused(page,imp.locator('#capture-name'));
   await insideModal(page,imp);
   const ax=await cdp.send('Accessibility.getFullAXTree');
   assert.ok(!ax.nodes.some(n=>!n.ignored&&n.role?.value==='navigation'&&n.name?.value==='Main navigation'),'background navigation must be absent from browser accessibility tree while modal opens');
   await opener.evaluate(el=>el.focus());
   await focused(page,imp.locator('#capture-name'));
   await page.keyboard.press('Tab');
   await focused(page,imp.getByRole('button',{name:'Load fictional example',exact:true}));
   await page.keyboard.press('Tab');
   await focused(page,imp.getByRole('button',{name:'Load fictional inventory tutorial',exact:true}));
   await page.keyboard.press('Tab');
   assert.ok(await imp.locator('#capture-file').evaluate(el=>el===document.activeElement),'native file chooser is keyboard focusable');
   assert.ok(await imp.locator('.file-label').evaluate(el=>getComputedStyle(el).outlineStyle==='solid'),'visibly indicated file chooser focus');
   await page.keyboard.press('Tab');
   await focused(page,imp.locator('#capture-text'));
   await page.keyboard.press('Escape');
   await imp.waitFor({state:'hidden'});
   await focused(page,opener);

   await page.keyboard.press('Enter');
   await imp.getByRole('button',{name:'Load fictional example'}).click();
   await imp.getByRole('button',{name:'Import capture',exact:true}).click();
   await imp.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
   const row=page.locator('.traffic-table tbody tr').first();
   await row.focus();
   await page.keyboard.press('Space');
   const details=page.getByRole('dialog',{name:'Frame details'});
   await focused(page,details.getByRole('button',{name:'Close details'}));
   await insideModal(page,details);
   await page.keyboard.press('Tab');
   await focused(page,details.getByRole('button',{name:'Summary'}));
   await page.keyboard.press('Escape');await details.waitFor({state:'hidden'});
   assert.ok(await row.evaluate(el=>el===document.activeElement),'row focus restored');
   await page.keyboard.press('Enter');
   await details.waitFor();
   await details.getByRole('button',{name:'Close details'}).click();
   assert.ok(await row.evaluate(el=>el===document.activeElement),'row focus restored on click');

   const preview=page.getByRole('button',{name:'Preview export'});
   await preview.focus();await page.keyboard.press('Enter');
   const exp=page.getByRole('dialog',{name:'Preview redacted export'});
   await focused(page,exp.getByRole('button',{name:'Close export'}));
   await insideModal(page,exp);
   await page.keyboard.press('Tab');
   await focused(page,exp.locator('.export-preview'));
   await page.keyboard.press('Tab');
   await focused(page,exp.getByRole('button',{name:'Cancel'}));
   await page.keyboard.press('Tab');
   await focused(page,exp.getByRole('button',{name:'Download redacted JSON'}));
   // Native dialog excludes all background focusable elements; browser chrome may be one Tab stop.
   await page.keyboard.press('Tab');
   assert.ok(await exp.evaluate(el=>el.contains(document.activeElement)||document.activeElement===document.body),'Tab must not reach workspace');
   await page.keyboard.press('Escape');
   await exp.waitFor({state:'hidden'});
   await focused(page,preview);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no page-wide overflow');
  }
  assert.deepEqual(errors,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
