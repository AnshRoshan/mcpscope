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
async function hasFocus(locator){
 assert.ok(await locator.evaluate(el=>el===document.activeElement),'expected keyboard focus');
}
test('configuration review announces pending, error and success states; never steals focus after navigation',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let release;let pending;
  async function delayNextReview(){
   let arrive;pending=new Promise(resolve=>{arrive=resolve;});
   const gate=new Promise(resolve=>{release=resolve;});
   await page.route('**/api/config-review',async route=>{arrive();await gate;await route.continue();},{times:1});
  }
  await page.goto(base);
  const editor=page.locator('#config-json');
  const scan=page.getByRole('button',{name:'Run static review'});
  const status=page.locator('.config-grid > section').getByRole('status');
  await status.waitFor({state:'attached'});
  assert.equal(await status.getAttribute('aria-live'),'polite');
  assert.equal(await status.getAttribute('aria-atomic'),'true');
  assert.match(await editor.getAttribute('aria-describedby'),/config-input-hint/);

  // An invalid text input is marked and its error describes the editor.
  await editor.fill('invalid fictional JSON');
  await delayNextReview();
  await scan.focus();await page.keyboard.press('Enter');
  await pending;
  assert.match(await status.textContent(),/Reviewing configuration/);
  assert.ok(await editor.isDisabled());
  release();
  const alert=page.getByRole('alert');
  await alert.waitFor({state:'visible'});
  assert.match(await alert.textContent(),/Configuration could not be reviewed/);
  assert.equal(await editor.getAttribute('aria-invalid'),'true');
  assert.match(await editor.getAttribute('aria-describedby'),/config-error/);
  await hasFocus(editor);
  assert.equal(await editor.inputValue(),'invalid fictional JSON','failed review retains draft');

  // Successful scan clears error/invalid state, announces completion and moves keyboard focus to results.
  await page.getByRole('button',{name:'Load fictional example'}).click();
  assert.equal(await editor.getAttribute('aria-invalid'),null);
  assert.doesNotMatch(await editor.getAttribute('aria-describedby'),/config-error/);
  await delayNextReview();
  await scan.focus();await page.keyboard.press('Enter');
  await pending;assert.match(await status.textContent(),/Reviewing configuration/);
  release();
  const heading=page.getByRole('heading',{name:'Review results'});
  await heading.waitFor();
  await hasFocus(heading);
  assert.match(await status.textContent(),/Review complete: \d+ rule indicators, \d+ declarations/);
  assert.equal(await editor.inputValue(),'');
  assert.ok(await page.getByRole('region',{name:'Rule findings'}).isVisible());
  await page.keyboard.press('Tab');
  const pin=page.getByRole('button',{name:'Pin as baseline'});
  await hasFocus(pin);
  await page.keyboard.press('Enter');
  assert.match(await status.textContent(),/pinned as baseline/);
  await page.getByRole('heading',{name:'Configuration drift since baseline'}).waitFor();
  const toggle=page.getByRole('button',{name:'Preview redacted report'});
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.focus();await page.keyboard.press('Enter');
  assert.equal(await page.getByRole('button',{name:'Hide export preview'}).getAttribute('aria-expanded'),'true');
  assert.ok(await page.locator('#config-export-preview').isVisible());
  const exportPreview=page.locator('#config-export-preview pre');
  assert.equal(await exportPreview.getAttribute('tabindex'),'0');
  await page.getByRole('button',{name:'Hide export preview'}).click();
  assert.ok(!(await page.locator('#config-export-preview').isVisible()));

  // If a user navigates away while local processing is pending, do not steal focus.
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await delayNextReview();
  await scan.focus();await page.keyboard.press('Enter');await pending;
  const settings=page.getByRole('button',{name:'Settings'});
  await settings.focus();await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  release();
  await page.waitForFunction(()=>document.querySelector('#config-results-heading'));
  await hasFocus(settings);
  await page.getByRole('button',{name:'Config review'}).click();
  await heading.waitFor();assert.match(await status.textContent(),/Review complete/);

  // Mobile uses the same asynchronous state and focus navigation.
  await page.setViewportSize({width:360,height:844});
  await page.getByRole('button',{name:'Load fictional example'}).click();
  await scan.focus();await page.keyboard.press('Enter');
  await heading.waitFor();await hasFocus(heading);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no layout overflow');
  assert.deepEqual(errors,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});

