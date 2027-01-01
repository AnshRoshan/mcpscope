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

test('documented synthetic MCPorter fixture imports through real loopback worker and exports isolated scopes',{timeout:60000},async()=>{
 const fixture=fileURLToPath(new URL('../docs/examples/mcporter.ndjson',import.meta.url));
 const input=await readFile(fixture,'utf8');
 // HTML textarea values normalize CRLF/CR to LF regardless of checkout convention.
 const textareaInput=input.replace(/\r\n?/g,'\n');
 const crlfInput=textareaInput.replace(/\n/g,'\r\n');
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),outbound=[],errors=[],requests=[];
  await context.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(base+'/')&&!url.startsWith('blob:')&&!url.startsWith('data:')){outbound.push(url);return route.abort();}
   if(url.endsWith('/api/capture')&&route.request().method()==='POST')requests.push(route.request().postDataJSON());
   return route.continue(); // No mocks: the real server and worker handle the fixture.
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(base);
  await page.locator('.top-actions button').click();
  const modal=page.getByRole('dialog',{name:'Import capture'});
  await modal.locator('#capture-format').selectOption('mcporter');
  await modal.locator('#capture-file').setInputFiles(fixture);
  await page.waitForFunction(expected=>document.querySelector('#capture-text').value===expected,textareaInput);
  assert.equal(await modal.locator('#capture-text').inputValue(),textareaInput);
  // Exercise CRLF file content on every platform, even when checkout used LF.
  await modal.locator('#capture-text').fill('');
  await modal.locator('#capture-file').setInputFiles({name:'mcporter.ndjson',mimeType:'application/x-ndjson',buffer:Buffer.from(crlfInput)});
  await page.waitForFunction(expected=>document.querySelector('#capture-text').value===expected,textareaInput);
  assert.equal(await modal.locator('#capture-text').inputValue(),textareaInput);
  await modal.locator('#capture-name').fill('Fictional NDJSON');
  await modal.getByRole('button',{name:'Import capture',exact:true}).click();
  await modal.waitFor({state:'hidden'});
  assert.equal(requests.length,1);assert.equal(requests[0].format,'mcporter');assert.equal(requests[0].text,crlfInput); // File-read state preserves the original bytes sent to the worker.
  const captures=page.locator('.capture-list .capture-item');
  assert.equal(await captures.count(),3);
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const select=async(server,initiator)=>{await captures.filter({hasText:'Fictional NDJSON / '+server+' / '+initiator}).click();};
  const evidence=[
   {server:'server-1',initiator:'send',ids:[1,7],times:[20,40],coverage:'observed',calls:1,p50:40,p95:40},
   {server:'server-2',initiator:'send',ids:[1,7,'7'],times:[9,70,25],coverage:'observed',calls:2,p50:25,p95:70},
   {server:'server-1',initiator:'recv',ids:[7],times:[10],coverage:'unknown',calls:0},
  ];
  for(const expected of evidence){
   await select(expected.server,expected.initiator);await nav('Traffic').click();
   const provenance=page.getByLabel('Capture provenance');
   assert.match(await provenance.textContent(),new RegExp(expected.server+'.*initiator '+expected.initiator+'.*continuity unknown'));
   assert.equal(await page.locator('.traffic-table tbody tr').count(),expected.ids.length);
   await page.getByRole('button',{name:'Preview export'}).click();
   const preview=page.getByRole('dialog',{name:'Preview redacted export'});
   const raw=await preview.locator('.export-preview').textContent(),artifact=JSON.parse(raw);
   assert.deepEqual(artifact.capture.provenance,{format:'mcporter',server:expected.server,initiator:expected.initiator,sessionContinuity:'unknown',lifecycleCount:2});
   assert.equal(artifact.capture.surfaceCoverage,expected.coverage);
   assert.equal(artifact.frameCoverage,'all-retained');
   assert.deepEqual(artifact.frames.map(f=>f.request.id),expected.ids);
   assert.deepEqual(artifact.frames.map(f=>f.durationMs),expected.times);
   assert.ok(artifact.frames.every(f=>f.status==='ok'));
   if(expected.server==='server-2'){
    assert.equal(artifact.resultIssues.length,1);
    assert.equal(artifact.resultIssues[0].ordinal,2);
    assert.equal(artifact.resultIssues[0].path,'/result/structuredContent/title');
   }else assert.deepEqual(artifact.resultIssues,[]);
   if(expected.calls){
    assert.equal(artifact.metrics.length,1);
    assert.equal(artifact.metrics[0].matched,expected.calls);
    assert.equal(artifact.metrics[0].p50,expected.p50);
    assert.equal(artifact.metrics[0].p95,expected.p95);
    assert.equal(artifact.metrics[0].errors,0);
   }else assert.deepEqual(artifact.metrics,[]);
   assert.doesNotMatch(raw,/fictional-alpha|fictional-beta|_meta|\$transport\/(?:start|close)/);
   assert.doesNotMatch(await page.locator('body').textContent(),/fictional-alpha|fictional-beta/);
   const download=page.waitForEvent('download');
   await preview.getByRole('button',{name:'Download redacted JSON'}).click();
   assert.deepEqual(JSON.parse(await readFile(await (await download).path(),'utf8')),artifact);
   if(await preview.isVisible())await preview.getByRole('button',{name:'Close export'}).click();
  }
  await select('server-1','send');await nav('Config review').click();
  await page.locator('#config-json').fill(JSON.stringify({mcpServers:{fixture:{tools:[{name:'read_note',scope:'fictional'}]}}}));
  await page.getByRole('button',{name:'Run static review'}).click();
  await page.getByRole('heading',{name:'Review results'}).waitFor();
  const match=page.getByText('Matching names',{exact:true}).locator('..');
  assert.match(await match.textContent(),/1\s*\/\s*1/);
  await select('server-1','recv');
  assert.match(await page.locator('.config-results').textContent(),/receive-initiated.*served by the recording client.*excluded from configured-server name comparison/);
  assert.equal(await match.count(),0);
  assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
