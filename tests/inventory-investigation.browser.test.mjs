import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(candidate=>candidate&&existsSync(candidate));
 if(!path)throw Error('Set CHROME_PATH to an installed Chromium browser.');
 return path;
}
const fixture=name=>fileURLToPath(new URL('../docs/examples/incident-inventory/'+name,import.meta.url));
const marker='FICTIONAL_REDACTION_TUTORIAL_ONLY';
const expectedMetrics=[
 ['update_inventory',4,4,0,1,25,160],
 ['lookup_batch',2,1,1,1,5,5],
 ['read_inventory_file',2,2,0,0,15,30],
];

test('fictional inventory investigation guide reproduces actual static, temporal schema, traffic and exact export evidence',{timeout:90000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),outbound=[],errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  // All local API calls continue to the actual worker. Any outbound page request fails acceptance.
  await context.route('**/*',r=>{
   const u=r.request().url();
   if(!u.startsWith(base+'/')){outbound.push(u);return r.abort();}
   if(r.request().method()==='POST')posts.push(new URL(u).pathname);
   return r.continue();
  });
  await page.goto(base);
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const go=async name=>nav.getByRole('button').filter({has:page.getByText(name,{exact:true})}).click();
  const metric=label=>page.getByText(label,{exact:true}).locator('..').locator('strong');
  const configPath=fixture('configuration.json'),recordingPath=fixture('recorded-incident.ndjson');
  const configText=await readFile(configPath,'utf8'),recordingText=await readFile(recordingPath,'utf8');
  assert.equal(recordingText.trim().split(/\r?\n/).length,20);
  await page.getByLabel('Choose configuration JSON').setInputFiles(configPath);
  const staticPending=page.waitForResponse(r=>r.url()===base+'/api/config-review'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Run static review'}).click();
  const staticResponse=await staticPending;assert.equal(staticResponse.status(),200);assert.equal(staticResponse.request().postData(),configText);
  const report=await staticResponse.json();
  assert.equal(report.score,22);assert.equal(report.triples.length,2);assert.equal(report.coverage.truncated,false);
  assert.deepEqual(report.findings.map(f=>[f.ruleId,f.severity]).sort(),[['broad-scope','medium'],['injection-write','high']]);
  await page.getByRole('heading',{name:'Review results'}).waitFor();
  assert.equal(await metric('REVIEW PRIORITY').textContent(),'22/100');assert.equal(await metric('RULE HITS').textContent(),'2');
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const configPreview=await page.getByLabel('Exact redacted JSON').textContent();assert.deepEqual(JSON.parse(configPreview),report);
  const staticDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Download reviewed JSON'}).click();
  assert.equal(await readFile(await (await staticDownload).path(),'utf8'),configPreview);

  await page.locator('.top-actions button').click();
  const modal=page.getByRole('dialog',{name:'Import capture'});
  assert.equal(await modal.locator('#capture-format').inputValue(),'generic');
  await modal.locator('#capture-name').fill('Fictional inventory incident');
  await modal.locator('#capture-file').setInputFiles(recordingPath);
  const capturePending=page.waitForResponse(r=>r.url()===base+'/api/capture'&&r.request().method()==='POST');
  await modal.getByRole('button',{name:'Import capture',exact:true}).click();
  const captureResponse=await capturePending;assert.equal(captureResponse.status(),200);assert.equal(JSON.parse(captureResponse.request().postData()).text,recordingText);
  const capture=await captureResponse.json();await modal.waitFor({state:'hidden'});
  assert.equal(capture.frames.length,11);assert.equal(capture.tools.length,5);assert.equal(capture.surfaceCoverage,'observed');
  assert.equal(capture.inspection.violations.filter(v=>v.rule==='MCP-TOOL-NAME-AMBIGUOUS').length,4);
  assert.deepEqual(capture.frames.map(f=>[f.status,f.durationMs]),[['ok',15],['ok',10],['ok',160],['ok',50],['notification',null],['ok',30],['ok',10],['ok',20],['error',25],['tool error',5],['pending',null]]);
  assert.deepEqual(capture.inputReviews.map(r=>[r.ordinal+1,r.status,r.reason]),[[1,'skipped','schema-unobserved'],[3,'invalid','schema-violation'],[4,'valid','conforms'],[6,'skipped','schema-unobserved'],[8,'valid','conforms'],[9,'invalid','schema-violation'],[10,'valid','conforms'],[11,'valid','conforms']]);
  assert.deepEqual(capture.resultIssues.map(r=>[r.ordinal+1,r.reason??null]),[[1,'catalog-unobserved'],[3,null],[4,'catalog-changed'],[6,'catalog-unobserved']]);
  assert.equal(capture.resultIssues[1].path,'/result/structuredContent/changed');
  assert.doesNotMatch(JSON.stringify(capture),new RegExp(marker));
  assert.equal(capture.frames[0].request.params.arguments.access_token,'[REDACTED]');

  const rows=page.locator('.traffic-table tbody tr'),ids=()=>rows.locator('td:first-child').allTextContents();
  assert.deepEqual(await ids(),Array.from({length:11},(_,i)=>String(i+1).padStart(3,'0')));
  const search=page.getByLabel('Filter traffic'),timing=page.getByLabel('Timing evidence'),order=page.getByLabel('Row order'),status=page.getByLabel('Status',{exact:true});
  const facet=page.locator('.traffic-facets summary');
  await facet.click();
  const reset=async()=>page.getByRole('button',{name:'Reset traffic view'}).click();
  async function slowCalls(){
   await search.fill('method:tools/call');await timing.selectOption('minimum');await page.getByLabel('Minimum milliseconds').fill('30');await order.selectOption('slowest');
   assert.deepEqual(await ids(),['003','004','006']);
  }
  const detail=page.getByRole('dialog',{name:'Frame details'});
  async function selectFrame(number){
   await rows.filter({has:page.locator('td:first-child',{hasText:new RegExp('^'+String(number).padStart(3,'0')+'$')})}).click();
   await detail.waitFor();assert.match(await detail.innerText(),new RegExp('FRAME '+String(number).padStart(3,'0')));
  }
  async function closeFrame(){await detail.getByRole('button',{name:'Close details'}).click();await detail.waitFor({state:'hidden'});}
  async function payload(tab){await detail.getByRole('button',{name:tab,exact:true}).click();return JSON.parse(await detail.getByLabel('Redacted payload JSON').textContent());}
  await slowCalls();assert.equal(await rows.first().locator('.result-badge').textContent(),'schema note');
  await selectFrame(3);assert.match(await detail.innerText(),/OUTPUT REVIEW NOTE/);assert.match(await detail.innerText(),/must be boolean/);
  assert.equal((await payload('Request')).params.arguments.quantity,'2');assert.equal((await payload('Response')).result.structuredContent.changed,'yes');await closeFrame();
  await reset();await status.selectOption('error');assert.deepEqual(await ids(),['009']);
  await status.selectOption('tool error');assert.deepEqual(await ids(),['010']);
  await reset();await search.fill('method:tools/call');await timing.selectOption('missing');assert.deepEqual(await ids(),['011']);await reset();
  await selectFrame(2);const oldTools=(await payload('Response')).result.tools;await closeFrame();
  await selectFrame(5);assert.equal((await payload('Request')).method,'notifications/tools/list_changed');await closeFrame();
  await selectFrame(7);const freshTools=(await payload('Response')).result.tools;await closeFrame();
  assert.deepEqual(oldTools.find(t=>t.name==='update_inventory').inputSchema.required,['sku','quantity']);
  assert.deepEqual(freshTools.find(t=>t.name==='update_inventory').inputSchema.required,['sku','quantity','revision']);
  assert.ok(freshTools.some(t=>t.name==='lookup_batch'));

  await go('Tools');
  const evidence=page.getByRole('region',{name:'Recorded call evidence'}),selector=evidence.getByLabel('Recorded call',{exact:true});
  const verdicts=[
   [1,'Result received','No prior definition','No prior definition'],
   [3,'Result received','Does not match','Review note recorded'],
   [4,'Result received','Matches observed schema','Catalog changed'],
   [6,'Result received','No prior definition','No prior definition'],
   [8,'Result received','Matches observed schema','Not reported'],
   [9,'RPC error','Does not match','Not evaluated'],
   [10,'Tool reported an error','Matches observed schema','Not evaluated'],
   [11,'No matched response','Matches observed schema','Not evaluated'],
  ];
  assert.deepEqual(await selector.locator('option').allTextContents(),verdicts.map(([frame])=>'Frame '+frame));
  for(const [frame,...titles] of verdicts){await selector.selectOption(String(frame-1));assert.deepEqual(await evidence.locator('dd strong').allTextContents(),titles);}
  assert.ok(!(await evidence.innerText()).includes(marker));

  await go('Config review');assert.equal(await metric('Matching names').textContent(),'2 / 3');
  await page.getByRole('heading',{name:'Names without declaration match'}).waitFor();
  assert.equal(await page.locator('.config-summary li').filter({hasText:/^lookup_batch$/}).count(),1);
  await go('Metrics');
  for(const [tool,calls,matched,unresolved,error,p50,p95] of expectedMetrics){
   const cells=await page.locator('.data-table tbody tr').filter({has:page.getByText(tool,{exact:true})}).locator('td').allTextContents();
   assert.deepEqual(cells.slice(0,7),[tool,String(calls),String(matched),String(unresolved),p50+' ms',p95+' ms',String(error)]);
  }

  await go('Traffic');if(!await facet.evaluate(el=>el.parentElement.open))await facet.click();
  await slowCalls();await page.getByRole('button',{name:'Preview export'}).click();
  const preview=page.getByRole('dialog',{name:'Preview redacted export'});
  const exact=await preview.getByLabel('Exact redacted JSON').textContent(),exported=JSON.parse(exact);
  assert.match(await preview.innerText(),/Includes 11 retained frames; traffic filters do not limit export/);
  assert.equal(exported.frameCoverage,'all-retained');assert.equal(exported.partial,false);
  assert.deepEqual(exported.frames,capture.frames);assert.deepEqual(exported.resultIssues,capture.resultIssues);
  assert.deepEqual(exported.metrics.map(m=>[m.tool,m.calls,m.matched,m.unresolved,m.errors,m.p50,m.p95]),expectedMetrics);
  assert.ok(!Object.hasOwn(exported,'inputReviews'),'capture-1 currently does not include input review verdicts; update the guide if this changes');
  assert.doesNotMatch(exact,new RegExp(marker));assert.equal(exported.frames[0].request.params.arguments.access_token,'[REDACTED]');
  const captureDownload=page.waitForEvent('download');await preview.getByRole('button',{name:'Download redacted JSON'}).click();
  assert.equal(await readFile(await (await captureDownload).path(),'utf8'),exact);
  assert.deepEqual(posts,['/api/config-review','/api/capture']);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.deepEqual(await context.cookies(),[]);
  await page.reload();await go('Tools');await page.getByRole('heading',{name:'Inspect an MCP capture'}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});