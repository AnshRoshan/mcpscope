import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
test('documented synthetic saved capture surfaces load through real worker without restoring traffic',{timeout:60000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),blocked=[],errors=[],posts=[];
  await context.route('**/*',route=>{
   const url=route.request().url();if(!url.startsWith(base+'/')&&!url.startsWith('blob:')&&!url.startsWith('data:')){blocked.push(url);return route.abort();}
   if(route.request().method()==='POST')posts.push({url,body:route.request().postDataBuffer()});
   return route.continue(); // actual local worker; no response mocking
  });
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);await page.goto(base);
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const captures=page.locator('.capture-list .capture-item'),options=page.locator('#diff-a option');
  await nav('Diff').click();await page.getByRole('heading',{name:'Diff',exact:true}).waitFor();
  const picker=page.getByLabel('Load saved capture surface');
  const count=async n=>{await page.getByText(n+' snapshots in workspace',{exact:true}).waitFor();assert.equal(await options.count(),n+1);};
  async function load(filename,expectedStatus){
   const path=fileURLToPath(new URL('../docs/examples/saved-surfaces/'+filename+'.json',import.meta.url));
   const bytes=await readFile(path);
   const reply=page.waitForResponse(r=>r.url()===base+'/api/saved-surface'&&r.request().method()==='POST');
   await picker.setInputFiles(path);const result=await reply;assert.equal(result.status(),expectedStatus);
   assert.deepEqual(posts.at(-1).body,bytes,'exact selected bytes submitted to local endpoint');
   assert.equal(await picker.inputValue(),'');
   const out=await result.json(),artifact=JSON.parse(bytes.toString('utf8'));
   if(expectedStatus===200){
    assert.deepEqual(out,{kind:'saved-capture-surface',origin:'supplied-artifact',name:artifact.capture.name,createdAt:artifact.capture.createdAt,surface:artifact.capture.tools,surfaceObserved:true,surfaceCoverage:artifact.capture.surfaceCoverage,frameCoverage:'all-retained',frameCount:1,retainedFrameCount:1});
    assert.doesNotMatch(JSON.stringify(out),/FICTIONAL_CURSOR|tools\/list/);
   }else assert.deepEqual(Object.keys(out),['error']);
   return out;
  }
  await count(0);await load('observed',200);await count(1);
  await load('paged-empty',200);await count(2);
  assert.equal(await captures.count(),0);
  assert.match(await options.nth(1).textContent(),/Fictional catalog.*user-supplied, unauthenticated/);
  assert.match(await options.nth(2).textContent(),/Fictional paged empty catalog.*possibly incomplete.*user-supplied, unauthenticated/);
  await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:2});
  const diff=page.locator('.diff-results');let comparison=await diff.textContent();
  assert.match(comparison,/User-supplied artifact evidence is unauthenticated/);
  assert.match(comparison,/Whole-tool additions and removals are unconfirmed/);
  assert.match(comparison,/1\/1 reported retained frames \(all retained\); frames not imported/);
  assert.match(comparison,/read_note.*removal unconfirmed/);assert.match(comparison,/0 potentially breaking/);
  assert.doesNotMatch(await page.locator('body').innerText(),/FICTIONAL_CURSOR|tools\/list/);
  await load('absent',400);await page.getByRole('alert').waitFor();await count(2);
  assert.match(await page.getByRole('alert').textContent(),/could not be loaded/);
  assert.equal(await diff.textContent(),comparison,'failed load preserves existing comparison');
  assert.equal(await captures.count(),0);
  // Supplied surfaces neither create traffic nor permit an export of manufactured frames.
  for(const tab of ['Traffic','Metrics']){
   await nav(tab).click();await page.getByRole('heading',{name:'Inspect an MCP capture'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Preview export'}).count(),0);
   assert.equal(await page.locator('.traffic-table tbody tr').count(),0);
  }
  assert.deepEqual(posts.map(p=>p.url),Array(3).fill(base+'/api/saved-surface'));
  await nav('Settings').click();page.once('dialog',d=>d.accept());
  const clear=page.getByRole('button',{name:'Clear capture workspace'});assert.ok(await clear.isEnabled());await clear.click();
  await nav('Diff').click();await count(0);assert.equal(await captures.count(),0);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await load('observed',200);await count(1);await page.reload();await nav('Diff').click();await count(0);
  assert.deepEqual(posts.map(p=>p.url),Array(4).fill(base+'/api/saved-surface'));
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
