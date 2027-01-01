import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){
 const paths=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=paths.find(x=>x&&existsSync(x));if(!path)throw Error('Set CHROME_PATH to a local Chromium browser');return path;
}
const req=(id,version)=>({jsonrpc:'2.0',id,method:'initialize',params:{protocolVersion:version,clientInfo:{name:'FICTIONAL_PRIVATE_CLIENT'}}});
const res=(id,version)=>({jsonrpc:'2.0',id,result:{protocolVersion:version,serverInfo:{name:'FICTIONAL_PRIVATE_SERVER'}}});
test('observed initialize version panel stays count-only, scope-local, filter-independent and explicit about absent version evidence',{timeout:90000},async()=>{
 const app=await start(0),base='http://127.0.0.1:'+app.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,320]){
   const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'}),page=await context.newPage(),posts=[],blocked=[],errors=[];
   await context.route('**/*',r=>{const url=r.request().url();if(!url.startsWith(base+'/')){blocked.push(url);return r.abort();}if(r.request().method()==='POST')posts.push(new URL(url).pathname);return r.continue()});
   page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);await page.goto(base);
   const load=async(name,text,format='generic')=>{await page.locator('.top-actions button').click();const modal=page.getByRole('dialog',{name:'Import capture'});await modal.locator('#capture-name').fill(name);await modal.locator('#capture-format').selectOption(format);await modal.locator('#capture-text').fill(text);await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.waitFor({state:'hidden'});};
   const panel=page.locator('.initialize-evidence');
   const open=async()=>{await panel.waitFor(); if(!(await panel.evaluate(e=>e.open))){await panel.locator('summary').focus();await page.keyboard.press('Enter');}assert.ok(await panel.evaluate(e=>e.open));};
   await load('Fictional initialize',JSON.stringify([req(1,'2025-11-25'),res(1,'2025-06-18'),req(2,'FICTIONAL_PRIVATE_VERSION'),res(2,'2026-07-28'),req(3,'2024-11-05'),{jsonrpc:'2.0',id:4,method:'ping'},res(4,'2025-11-25')]));
   await open();assert.match(await panel.innerText(),/Retained initialize requests: 3/);assert.match(await panel.innerText(),/Matched result records: 2/);assert.match(await panel.innerText(),/Pending: 1/);assert.match(await panel.innerText(),/Multiple matched initialize results/);
   const row=label=>panel.locator('tbody tr').filter({has:page.getByRole('rowheader',{name:label,exact:true})});
   assert.deepEqual(await row('2025-11-25').locator('td').allTextContents(),['1','0']);assert.deepEqual(await row('2025-06-18').locator('td').allTextContents(),['0','1']);assert.deepEqual(await row('unrecognized').locator('td').allTextContents(),['1','1']);
   assert.doesNotMatch(await panel.innerText(),/FICTIONAL_PRIVATE|2026-07-28/);assert.match(await panel.innerText(),/not a negotiated version/);
   await page.getByLabel('Filter traffic').fill('method:ping');assert.match(await panel.innerText(),/Matched result records: 2/);
   assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   await load('No initialize',JSON.stringify([{jsonrpc:'2.0',id:11,method:'server/discover'},res(11,'2025-11-25')]));
   await open();assert.match(await panel.innerText(),/No matched initialize result retained/);assert.equal(await panel.locator('table').count(),0);
   const rowrec=(server,dir,msg)=>({...msg,_meta:{server,dir,ts:'2027-01-01T00:00:00.000Z'}});
   await load('Fictional recorder',[rowrec('FICTIONAL_A','send',req(1,'2025-11-25')),rowrec('FICTIONAL_B','send',req(1,'2024-11-05')),rowrec('FICTIONAL_A','recv',res(1,'2025-06-18')),rowrec('FICTIONAL_B','recv',res(1,'2024-11-05'))].map(JSON.stringify).join('\n'),'mcporter');
   await open();assert.match(await panel.innerText(),/Matched result records: 1/);assert.deepEqual(await row('2025-11-25').locator('td').allTextContents(),['1','0']);
   if(width===320)await page.getByRole('button',{name:'Open navigation'}).click();
   await page.locator('.capture-list .capture-item').filter({hasText:'Fictional recorder / server-2 / send'}).click();
   await open();assert.match(await panel.innerText(),/Matched result records: 1/);assert.deepEqual(await row('2024-11-05').locator('td').allTextContents(),['1','1']);assert.deepEqual(await row('2025-11-25').locator('td').allTextContents(),['0','0']);
   assert.deepEqual(posts,['/api/capture','/api/capture','/api/capture']);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);await context.close();
  }
 }finally{if(browser)await browser.close();app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
});
