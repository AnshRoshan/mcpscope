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
async function focused(locator){
 assert.ok(await locator.evaluate(el=>el===document.activeElement),'Expected keyboard focus: '+await locator.getAttribute('aria-label'));
}
test('mobile navigation hides closed controls, traps keyboard focus, and restores its opener',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:360,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage();
  await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  page.setDefaultTimeout(8000);
  const cdp=await context.newCDPSession(page);
  const visibleAX=async(role,name)=>(await cdp.send('Accessibility.getFullAXTree')).nodes.some(n=>!n.ignored&&n.role?.value===role&&n.name?.value===name);
  await page.goto(base);
  const sidebar=page.locator('.sidebar'),menu=page.getByRole('button',{name:'Open navigation'}),close=sidebar.getByRole('button',{name:'Close navigation'});
  await sidebar.waitFor({state:'hidden'});
  assert.equal(await visibleAX('navigation','Main navigation'),false);
  await menu.focus();await page.keyboard.press('Shift+Tab');
  assert.ok(!(await sidebar.evaluate(el=>el.contains(document.activeElement))),'closed sidebar must not accept focus');
  await menu.focus();await page.keyboard.press('Enter');
  await sidebar.waitFor({state:'visible'});
  await focused(close);
  assert.equal(await sidebar.getAttribute('role'),'dialog');
  assert.equal(await sidebar.getAttribute('aria-modal'),'true');
  assert.equal(await visibleAX('navigation','Main navigation'),true);
  assert.equal(await visibleAX('heading','Configuration review'),false,'background must not remain accessible when nav covers it');
  await page.keyboard.press('Shift+Tab');
  const sideImport=sidebar.getByRole('button',{name:'Import capture'});
  await focused(sideImport);
  await page.keyboard.press('Tab');await focused(close);
  await page.keyboard.press('Tab');
  await focused(sidebar.getByRole('button',{name:'Config review'}));
  await page.keyboard.press('Escape');await sidebar.waitFor({state:'hidden'});
  await focused(menu);
  assert.equal(await menu.getAttribute('aria-expanded'),'false');

  // Clicking a destination closes the overlay and restores focus to its opener.
  await page.keyboard.press('Enter');
  await sidebar.getByRole('button',{name:'Settings'}).focus();
  await page.keyboard.press('Enter');
  await sidebar.waitFor({state:'hidden'});
  await focused(menu);
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();

  // Opening a native import dialog from the sidebar and cancelling restores the sidebar opener.
  await page.keyboard.press('Enter');
  await sideImport.focus();await page.keyboard.press('Enter');
  const modal=page.getByRole('dialog',{name:'Import capture'});
  await modal.waitFor();
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  await focused(sideImport);
  await page.keyboard.press('Escape');await sidebar.waitFor({state:'hidden'});
  await focused(menu);

  // A desktop resize restores normal navigation and workspace accessibility.
  await page.keyboard.press('Enter');
  await page.setViewportSize({width:1280,height:844});
  await page.waitForFunction(()=>document.querySelector('.sidebar').getAttribute('role')!=='dialog');
  assert.ok(await sidebar.isVisible());
  assert.equal(await visibleAX('heading','Settings'),true);
  assert.equal(await visibleAX('navigation','Main navigation'),true);
  assert.equal(await page.locator('.workspace').getAttribute('inert'),null);
  await page.setViewportSize({width:360,height:844});
  await sidebar.waitFor({state:'hidden'});
  assert.equal(await visibleAX('navigation','Main navigation'),false);
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
