import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
import {reviewPortability} from '../tools/client-portability.mjs';

const browserPath=()=>[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(path=>path&&existsSync(path));
const marker='PRIVATE_SYNTHETIC_PORTABILITY_CANARY';
test('browser portability preflight shares fixture counts, never posts raw input, and remains separate from static review',{timeout:60000},async()=>{
 let server,browser,connections=0,sentinelRequests=0;
 const sentinel=createServer((_req,res)=>{sentinelRequests++;res.writeHead(503);res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 try{
  server=await start(0);const base='http://127.0.0.1:'+server.address().port;
  const executablePath=browserPath();assert.ok(executablePath,'Set CHROME_PATH to an installed Chromium-family browser.');
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'});const attempted=[],posts=[],errors=[];
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:')||url.startsWith('blob:')||url==='about:blank')return route.continue();attempted.push(url);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));page.on('request',req=>{if(req.method()==='POST')posts.push(new URL(req.url()).pathname);});
  await page.goto(base);
  const editor=page.locator('#config-json'),button=page.getByRole('button',{name:'Check Copilot portability'}),choose=page.getByLabel('Choose configuration JSON');
  const result=page.getByRole('region',{name:'Copilot portability preflight'}),heading=result.getByRole('heading',{name:'Copilot portability preflight'});
  assert.equal(await button.count(),1);assert.ok(await button.isDisabled());
  // Use the exact checked-in synthetic CLI example; browser format is not an approximation.
  const fixture=JSON.parse(await readFile(new URL('../docs/examples/editor-portability.json',import.meta.url),'utf8'));
  fixture.servers.localDemo.args.push(marker+'_PATH');
  fixture.servers.localDemo.env.PRIVATE_VALUE='${env:'+marker+'}';
  fixture.servers.remoteDemo.url='http://127.0.0.1:'+sentinel.address().port+'/'+marker;
  fixture.servers.remoteDemo.headers={['X-'+marker]:marker+'_TOKEN'};
  fixture.servers.remoteDemo.oauth.clientId=marker+'_CLIENT';
  const raw=JSON.stringify(fixture,null,2),expected=reviewPortability(fixture);
  await choose.setInputFiles({name:marker+'.json',mimeType:'application/json',buffer:Buffer.from(raw)});
  await page.waitForFunction(value=>document.querySelector('#config-json').value===value,raw);
  await button.focus();await page.keyboard.press('Enter');await result.waitFor();
  assert.ok(await heading.evaluate(el=>el===document.activeElement),'keyboard preflight advances focus to result heading');
  assert.match(await result.getByRole('status').textContent(),/Review needed.*2 server declarations.*8 hint groups/);
  const guidance=result.getByRole('list',{name:'Portability guidance'}).getByRole('listitem');
  assert.equal(await guidance.count(),expected.observations.length);
  for(const [index,h] of expected.observations.entries())assert.ok((await guidance.nth(index).textContent()).includes(h.guidance));
  assert.ok(!(await result.textContent()).includes(marker));assert.match(await result.textContent(),/not a compatibility verdict/);
  assert.equal(await editor.inputValue(),raw);assert.deepEqual(posts,[]);
  assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:800});
   assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  // Browser-only preflight can remain visible while the same sanitized draft is scanned,
  // but it must never change the review artifact or expose private input in its result.
  await page.getByRole('button',{name:'Run static review'}).click();
  const reviewHeading=page.getByRole('heading',{name:'Review results'});await reviewHeading.waitFor();
  assert.equal(await editor.inputValue(),'');assert.ok(await result.isVisible());assert.deepEqual(posts,['/api/config-review']);
  assert.ok(!(await result.textContent()).includes(marker));
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const report=JSON.parse(await page.locator('#config-export-preview pre').textContent());
  assert.equal(report.schemaVersion,1);assert.ok(!Object.hasOwn(report,'portability'));assert.ok(!Object.hasOwn(report.coverage,'portability'));
  // A delayed file read cannot leave guidance for the previous editable draft.
  await editor.fill(JSON.stringify({mcpServers:{older:{type:'stdio',command:'fictional'}}}));
  await page.evaluate(()=>{
   const original=File.prototype.arrayBuffer;
   File.prototype.arrayBuffer=function(){
    const self=this;
    if(self.name!=='delayed-fictional.json')return original.call(self);
    return new Promise(resolve=>{window.finishFixtureRead=()=>resolve(original.call(self));});
   };
  });
  const replacement=JSON.stringify({servers:{newer:{type:'stdio',command:'fictional'}}});
  await choose.setInputFiles({name:'delayed-fictional.json',mimeType:'application/json',buffer:Buffer.from(replacement)});
  await page.waitForFunction(()=>typeof window.finishFixtureRead==='function');
  await button.click();assert.match(await result.getByRole('status').textContent(),/No listed differences/);
  await page.evaluate(()=>window.finishFixtureRead());
  await page.waitForFunction(value=>document.querySelector('#config-json').value===value,replacement);
  assert.equal(await result.count(),0);
  // A new draft discards old portability guidance. Unsupported/malformed inputs fail with no echo or post.
  await editor.fill('{"servers":{"'+marker+'":null}}');assert.equal(await result.count(),0);
  await button.click();await result.getByRole('alert').waitFor();assert.ok(!(await result.textContent()).includes(marker));assert.deepEqual(posts,['/api/config-review']);
  await editor.fill('{"mcp":{"servers":{}}}');await button.click();assert.match(await result.getByRole('alert').textContent(),/standalone/);
  // The input can be valid for static review while outside the portability subset.
  assert.ok(await page.getByRole('button',{name:'Run static review'}).isEnabled());
  await editor.fill(' '.repeat(200001)+'{}');await button.click();assert.match(await result.getByRole('alert').textContent(),/exceeds 200 KB/);
  // Strict file decoder retains its existing error rather than producing a portability report for replacement characters.
  await choose.setInputFiles({name:marker+'.json',mimeType:'application/json',buffer:Buffer.from([0xff])});
  await page.locator('#config-error').waitFor();assert.match(await page.locator('#config-error').textContent(),/not valid UTF-8/);assert.equal(await result.count(),0);
  await editor.fill(JSON.stringify({mcpServers:{demo:{type:'stdio',command:'fictional',args:['${TOKEN}']}}}));
  await button.click();assert.match(await result.getByRole('status').textContent(),/No listed differences.*1 server declaration.*0 hint groups/);
  assert.match(await result.textContent(),/not proof of client compatibility/);assert.ok(await reviewHeading.isVisible());
  await page.getByRole('button',{name:'Clear configuration review'}).click();assert.equal(await result.count(),0);assert.equal(await reviewHeading.count(),0);assert.equal(await editor.inputValue(),'');assert.ok(await button.isDisabled());
  assert.deepEqual(posts,['/api/config-review']);assert.deepEqual(attempted,[]);assert.deepEqual(errors,[]);
  assert.equal(connections,0);assert.equal(sentinelRequests,0);await context.close();
 }finally{
  if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));
 }
});
