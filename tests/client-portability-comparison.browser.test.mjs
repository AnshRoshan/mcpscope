import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
import {reviewPortability} from '../tools/client-portability.mjs';
import {comparePortabilitySnapshots} from '../tools/portability-comparison.mjs';

const chrome=()=>[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(path=>path&&existsSync(path));
const marker='FICTIONAL_PRIVATE_COMPARISON';
test('two explicitly checked JSON drafts can be pinned and compared without retaining identities, posting input or altering JSON review',{timeout:90000},async()=>{
 let server,browser,connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 try{
  server=await start(0);const base='http://127.0.0.1:'+server.address().port;const executablePath=chrome();assert.ok(executablePath,'Set CHROME_PATH to an installed Chromium-family browser.');
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',acceptDownloads:true});
  const attempts=[],posts=[],errors=[];
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:')||url.startsWith('blob:')||url==='about:blank')return route.continue();attempts.push(url);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname);});
  await page.goto(base);
  const editor=page.locator('#config-json'),run=page.getByRole('button',{name:'Check Copilot portability'});
  await page.getByRole('button',{name:'Load fictional example',exact:true}).click();await page.getByRole('button',{name:'Run static review'}).click();
  await page.getByRole('heading',{name:'Review results'}).waitFor();await page.getByRole('button',{name:'Pin as baseline'}).click();await page.getByRole('button',{name:'Preview redacted report'}).click();
  const initial=await page.getByLabel('Exact redacted JSON').textContent(),priority=await page.locator('.config-results .summary-strip').textContent();
  const remote='http://127.0.0.1:'+sentinel.address().port+'/'+marker;
  const before={servers:{[marker+'1']:{type:'stdio',command:marker,args:['${input:'+marker+'}','${workspaceFolder}'],envFile:marker,sandboxEnabled:true},[marker+'2']:{type:'http',url:remote,headers:{Authorization:marker,authorization:marker}}},inputs:[{id:marker,type:'promptString'}]};
  const after={mcpServers:{[marker+'3']:{type:'stdio',command:marker,args:['${workspaceFolder}']},[marker+'4']:{type:'stdio',command:marker},[marker+'5']:{type:'http',url:remote,headers:{Authorization:marker}}}};
  const current=page.getByRole('region',{name:'Copilot portability preflight'}),panel=page.getByRole('region',{name:'Compare two Copilot preflights'}),results=panel.getByRole('region',{name:'Count-only portability comparison results'});
  assert.equal(await panel.count(),0);await editor.fill(JSON.stringify(before));await run.click();await current.waitFor();await panel.getByRole('button',{name:'Pin current preflight as before'}).click();
  assert.ok(await panel.getByRole('button',{name:'Use current preflight as after'}).isDisabled());assert.equal(await results.count(),0);
  assert.match(await panel.textContent(),/2 server declarations.*Review needed/);
  await editor.fill('{"servers":');assert.equal(await current.count(),0);assert.ok(await panel.isVisible());await run.click();await current.getByRole('alert').waitFor();assert.ok(await panel.getByRole('button',{name:'Use current preflight as after'}).isDisabled());
  await editor.fill(JSON.stringify(after));await run.click();await panel.getByRole('button',{name:'Use current preflight as after'}).click();await results.waitFor();
  assert.match(await results.textContent(),/Different server denominators: 2 before, 3 after/);
  const fileTable=results.getByRole('table',{name:'File-level hint presence'}),serverTable=results.getByRole('table',{name:'Server-level hint counts'});
  assert.deepEqual(await fileTable.getByRole('row').filter({hasText:'rootMapping'}).getByRole('cell').allTextContents(),['Listed','Not listed']);
  const header=serverTable.getByRole('row').filter({hasText:'headerShape'});
  assert.deepEqual(await header.getByRole('cell').allTextContents(),['1 of 2','0 of 3','-1']);
  const workspace=serverTable.getByRole('row').filter({hasText:'workspaceExpression'});
  assert.deepEqual(await workspace.getByRole('cell').allTextContents(),['1 of 2','1 of 3','0']);
  assert.match(await results.textContent(),/Equal counts do not establish identical servers/);
  const expected=comparePortabilitySnapshots(reviewPortability(before),reviewPortability(after));
  const event=page.waitForEvent('download');await results.getByRole('button',{name:'Download count-only portability comparison'}).click();const download=await event;
  assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),expected);
  assert.doesNotMatch(await panel.textContent(),new RegExp(marker));assert.equal(await page.getByLabel('Exact redacted JSON').textContent(),initial);assert.equal(await page.locator('.config-results .summary-strip').textContent(),priority);
  assert.deepEqual(posts,['/api/config-review']);assert.equal(connections,0);assert.equal(requests,0);
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:850});
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),'panel overflows at '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page overflows at '+width);
   for(const button of await panel.getByRole('button',{name:/Clear portability comparison|Download count-only/}).all()){const box=await button.boundingBox();assert.ok(box&&box.width>100&&box.height>=(width<480?44:31));}
  }
  // Editing does not relabel pinned evidence as the new draft, and clearing the parent review clears pins too.
  await editor.fill(JSON.stringify({mcpServers:{}}));assert.ok(await results.isVisible());assert.match(await panel.textContent(),/3 server declarations/);
  await run.click();await panel.getByRole('button',{name:'Replace before preflight'}).click();assert.equal(await results.count(),0);assert.ok(await panel.getByRole('button',{name:'Use current preflight as after'}).isDisabled());
  await editor.fill(JSON.stringify({mcpServers:{}}));await run.click();await panel.getByRole('button',{name:'Use current preflight as after'}).click();await results.waitFor();
  assert.match(await results.textContent(),/No file-level hint was listed/);assert.match(await results.textContent(),/No server-level hint was listed/);
  await panel.getByRole('button',{name:'Clear portability comparison'}).click();assert.equal(await results.count(),0);assert.ok(await panel.getByRole('button',{name:'Pin current preflight as before'}).isEnabled());assert.ok(await current.isVisible());
  await panel.getByRole('button',{name:'Pin current preflight as before'}).click();await page.getByRole('button',{name:'Clear configuration review'}).click();assert.equal(await current.count(),0);assert.equal(await panel.count(),0);assert.equal(await editor.inputValue(),'');
  assert.deepEqual(attempts,[]);assert.deepEqual(posts,['/api/config-review']);assert.deepEqual(errors,[]);assert.equal(connections,0);assert.equal(requests,0);await context.close();
 }finally{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));}
});
