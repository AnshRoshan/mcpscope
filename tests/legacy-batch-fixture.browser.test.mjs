import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const paths=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const found=paths.find(p=>p&&existsSync(p));if(!found)throw Error('Set CHROME_PATH to a locally installed Chromium browser.');
 return found;
}
test('documented historic batch fixture imports through real generic worker; mixed malformed batch cannot replace prior capture',{timeout:60000},async()=>{
 const fixture=fileURLToPath(new URL('../docs/examples/legacy-batch.jsonl',import.meta.url));
 // Deliberately cover Windows-style bytes on every runner. HTML textarea values normalize CRLF to LF.
 const input=(await readFile(fixture,'utf8')).replace(/\r?\n/g,'\r\n'),display=input.replace(/\r\n/g,'\n');
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});const page=await context.newPage(),blocked=[],errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await context.route('**/*',route=>{
   const u=route.request().url();
   if(!u.startsWith(base+'/')&&!u.startsWith('blob:')&&!u.startsWith('data:')){blocked.push(u);return route.abort();}
   if(route.request().method()==='POST')posts.push({url:u,body:route.request().postDataJSON()});
   return route.continue(); // Actual local worker is never mocked.
  });
  await page.goto(base);
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const captures=page.locator('.capture-list .capture-item'),traffic=page.locator('.traffic-table tbody tr');
  const modal=page.getByRole('dialog',{name:'Import capture'}),open=page.locator('.top-actions button');
  await open.click();assert.equal(await modal.locator('#capture-format').inputValue(),'generic');
  await modal.locator('#capture-file').setInputFiles({name:'legacy-batch.jsonl',mimeType:'application/jsonl',buffer:Buffer.from(input,'utf8')});
  await page.waitForFunction(value=>document.querySelector('#capture-text').value===value,display);
  await modal.locator('#capture-name').fill('Fictional historical batches');
  const accepted=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
  await modal.getByRole('button',{name:'Import capture',exact:true}).click();
  const response=await accepted;assert.equal(response.status(),200);const cap=await response.json();
  await modal.waitFor({state:'hidden'});assert.equal(await captures.count(),1);
  assert.equal(posts.length,1);assert.equal(posts[0].body.text,input);assert.ok(!Object.hasOwn(posts[0].body,'format'));
  assert.deepEqual(cap.frames.map(f=>[f.method,f.request.id,f.status,f.durationMs]),[['tools/list',1,'ok',20],['ping',2,'ok',20],['tools/call',7,'ok',40],['tools/call','7','ok',40]]);
  assert.equal(cap.tools.length,1);assert.equal(cap.tools[0].name,'read_note');assert.deepEqual(cap.inspection.violations,[]);assert.deepEqual(cap.anomalies,[]);
  assert.deepEqual(cap.inputReviews.map(x=>[x.ordinal,x.status]),[[2,'valid'],[3,'invalid']]);
  assert.equal(cap.resultIssues.length,1);assert.equal(cap.resultIssues[0].path,'/result/structuredContent/count');assert.equal(cap.resultIssues[0].ordinal,3);
  assert.equal(await traffic.count(),4);assert.equal(await page.locator('.traffic-table').getByText('schema note',{exact:true}).count(),1);
  await nav('Tools').click();assert.equal(await page.locator('.tool-list .tool-item').count(),1);assert.match(await page.locator('.tool-list').textContent(),/read_note/);
  const evidence=page.getByRole('region',{name:'Recorded call evidence'});
  assert.match(await evidence.innerText(),/Explicit request reviews: 2 \/ 2/);
  const selector=evidence.getByLabel('Recorded call');await selector.selectOption('2');assert.match(await evidence.innerText(),/Matches observed schema/);
  await selector.selectOption('3');assert.match(await evidence.innerText(),/Result received/);assert.match(await evidence.innerText(),/Does not match/);assert.match(await evidence.innerText(),/Review note recorded/);
  await nav('Metrics').click();const metrics=await page.locator('.data-table tbody tr').innerText();assert.match(metrics,/read_note/);assert.equal((metrics.match(/40 ms/g)||[]).length,2);
  await nav('Traffic').click();await page.getByRole('button',{name:'Preview export'}).click();
  const exportDialog=page.getByRole('dialog',{name:'Preview redacted export'});const original=JSON.parse(await exportDialog.getByLabel('Exact redacted JSON').textContent());
  assert.equal(original.frames.length,4);assert.equal(original.capture.tools.length,1);assert.equal(original.resultIssues.length,1);
  const download=page.waitForEvent('download');await exportDialog.getByRole('button',{name:'Download redacted JSON'}).click();assert.deepEqual(JSON.parse(await readFile(await (await download).path(),'utf8')),original);
  // Mixed request/response batch is rejected atomically, preserving existing capture.
  const malformed=JSON.stringify([[{jsonrpc:'2.0',id:1,method:'ping'},{jsonrpc:'2.0',id:1,result:{SYNTHETIC_BAD_MARKER:true}}]]);
  await open.click();await modal.locator('#capture-name').fill('Rejected mixed batch');
  await modal.locator('#capture-text').fill(malformed);
  const rejected=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
  await modal.getByRole('button',{name:'Import capture',exact:true}).click();const fail=await rejected;
  assert.equal(fail.status(),400);assert.doesNotMatch(await fail.text(),/SYNTHETIC_BAD_MARKER/);
  const alert=modal.getByRole('alert');await alert.waitFor();assert.equal(await captures.count(),1);
  assert.equal(await modal.locator('#capture-text').inputValue(),malformed);
  await modal.getByRole('button',{name:'Cancel'}).click();await modal.waitFor({state:'hidden'});
  assert.equal(await traffic.count(),4);assert.equal(await captures.count(),1);
  await page.getByRole('button',{name:'Preview export'}).click();assert.deepEqual(JSON.parse(await exportDialog.getByLabel('Exact redacted JSON').textContent()),original);
  assert.deepEqual(posts.map(x=>x.url),[base+'/api/capture',base+'/api/capture']);
  assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
