import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to an installed Chromium-family browser; no download is performed.');
 return path;
}

test('portable tool-selection browser review retains counts only, never contacts configured endpoint and downloads exact preview',{timeout:60000},async()=>{
 let sentinelRequests=0,sentinelConnections=0;
 const sentinel=createServer((_req,res)=>{sentinelRequests++;res.writeHead(503);res.end('Fictional endpoint must not be contacted');});
 sentinel.on('connection',()=>sentinelConnections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 let server,browser;
 try{
  server=await start(0);
  const base='http://127.0.0.1:'+server.address().port;
  const endpoint='http://127.0.0.1:'+sentinel.address().port+'/synthetic-mcp';
  const names=['delete_PRIVATE_SYNTHETIC_FILTER','read_PRIVATE_SYNTHETIC_FILTER'];
  const fixture={mcpServers:{wildcard_fixture:{type:'http',url:endpoint,tools:['*']},named_fixture:{command:'NEVER_EXECUTE_SYNTHETIC',tools:names}}};
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  const blocked=[],errors=[];
  await context.route('**/*',route=>{
   const url=route.request().url();
   if(url.startsWith(base+'/')||url==='about:blank'||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
   blocked.push(url);return route.abort();
  });
  const page=await context.newPage();page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  const editor=page.locator('#config-json');
  await editor.fill(JSON.stringify(fixture));
  const response=page.waitForResponse(res=>res.url()===base+'/api/config-review'&&res.request().method()==='POST');
  await page.getByRole('button',{name:'Run static review'}).click();
  const res=await response;assert.equal(res.status(),200);
  const workerReport=await res.json();
  await page.getByRole('heading',{name:'Review results'}).waitFor();
  assert.equal(await editor.inputValue(),'');
  assert.equal(await page.locator('.summary-strip > div').filter({hasText:'INFERRED SERVERS'}).locator('strong').textContent(),'2');
  const summary=page.getByText(/Portable tool selection: 1 wildcard servers/);
  assert.match(await summary.textContent(),/1 named-filter servers \(2 entries\)/);
  assert.match(await summary.textContent(),/Names omitted\. Filters are not observed tools or verified permissions; capabilities remain unknown\./);
  const results=page.locator('.config-results');
  assert.ok(!(await results.textContent()).includes('PRIVATE_SYNTHETIC_FILTER'));
  assert.ok(!JSON.stringify(workerReport).includes('PRIVATE_SYNTHETIC_FILTER'));
  assert.equal(workerReport.coverage.inferredServers,2);
  assert.deepEqual(workerReport.coverage.toolSelection,{wildcardServers:1,namedServers:1,namedEntries:2});
  const unknown=workerReport.triples.filter(t=>t.origin==='inferred'&&t.action==='unknown');
  assert.equal(unknown.length,2);
  assert.ok(workerReport.triples.every(t=>!Object.hasOwn(t,'toolName')));
  assert.ok(workerReport.findings.some(f=>f.ruleId==='unknown-tool'));
  assert.ok(workerReport.findings.some(f=>f.ruleId==='remote-transport'));
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const preview=await page.locator('#config-export-preview pre').textContent();
  assert.ok(!preview.includes('PRIVATE_SYNTHETIC_FILTER'));
  assert.deepEqual(JSON.parse(preview),workerReport);
  const event=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download reviewed JSON'}).click();
  const download=await event;
  assert.equal(download.suggestedFilename(),'mcpscope-static-review.json');
  assert.equal(await readFile(await download.path(),'utf8'),preview,'download bytes must match exact redacted preview');
  assert.deepEqual(blocked,[],'browser attempted no external or configured-endpoint requests');
  assert.deepEqual(errors,[]);
  assert.equal(sentinelRequests,0,'configured endpoint received no HTTP requests');
  assert.equal(sentinelConnections,0,'configured endpoint received no TCP connections');
  await context.close();
 }finally{
  if(browser)await browser.close();
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));
 }
});
