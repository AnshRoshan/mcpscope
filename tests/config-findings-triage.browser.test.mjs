import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
import {scan} from '../tools/engine.mjs';

const browserPath=()=>[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
const marker='PRIVATE_SYNTHETIC_TRIAGE_CANARY';
const rank=f=>['critical','high','medium','low'].indexOf(f.severity);
test('actual 500-retained finding triage preserves all evidence and exposes filters, pages and truncation on desktop/mobile',{timeout:60000},async()=>{
 let server,browser,connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.writeHead(503);res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 try{
  server=await start(0);const base='http://127.0.0.1:'+server.address().port;
  const executablePath=browserPath();assert.ok(executablePath,'Set CHROME_PATH to an installed browser.');
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',acceptDownloads:true});
  const attempts=[],errors=[],posts=[];
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:')||url.startsWith('blob:')||url==='about:blank')return route.continue();attempts.push(url);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname);});
  await page.goto(base);
  const editor=page.locator('#config-json'),button=page.getByRole('button',{name:'Run static review'}),results=page.getByRole('region',{name:'Rule findings'});
  const input={mcpServers:Object.fromEntries(Array.from({length:5},(_,i)=>['fixture'+i,{tools:Array.from({length:100},(_,j)=>({name:'fictional_'+i+'_'+j,scope:'fixture'}))}]))};
  input.mcpServers['a-priority']={type:'http',url:'http://127.0.0.1:'+sentinel.address().port+'/fixture',headers:{Authorization:'Bearer '+marker},tools:[{name:'read_email',scope:'fixture'},{name:'send_message',scope:'fixture'},{name:'delete_inventory',scope:'*'}]};
  const expected=JSON.parse(JSON.stringify(scan(input)));
  assert.equal(expected.findings.length,500);assert.equal(expected.coverage.truncated,true);assert.equal(expected.score,100);
  async function runReview(value){
   await editor.fill(JSON.stringify(value));const response=page.waitForResponse(r=>r.url()===base+'/api/config-review'&&r.request().method()==='POST');await button.click();
   const res=await response;assert.equal(res.status(),200);const report=await res.json();await results.waitFor();return report;
  }
  const report=await runReview(input);assert.deepEqual(report,expected);assert.equal(await editor.inputValue(),'');
  const status=results.getByRole('status'),query=results.getByLabel('Search findings'),severity=results.getByLabel('Severity',{exact:true}),rule=results.getByLabel('Rule type'),order=results.getByLabel('Order',{exact:true});
  const reset=results.getByRole('button',{name:'Reset findings view'}),next=results.getByRole('button',{name:'Next findings page'}),prev=results.getByRole('button',{name:'Previous findings page'});
  const rows=results.getByRole('list',{name:'Visible findings'}).getByRole('listitem');
  const ids=()=>rows.evaluateAll(els=>els.map(e=>e.dataset.findingFingerprint));
  const priority=report.findings.slice().sort((a,b)=>rank(a)-rank(b));
  assert.match(await status.textContent(),/Showing 1–25 of 500 matches.*500 retained.*475 matches on other pages/);
  assert.match(await results.textContent(),/Scan coverage was truncated; additional findings may have been omitted/);
  assert.equal(await rows.count(),25);assert.deepEqual(await ids(),priority.slice(0,25).map(f=>f.fingerprint));
  assert.ok(await prev.isDisabled());assert.ok(await reset.isDisabled());
  const traversed=[];for(let i=1;i<=20;i++){
   traversed.push(...await ids());
   if(i<20){await next.click();assert.match(await status.textContent(),new RegExp('Showing '+(i*25+1)+'–'+((i+1)*25)+' of 500'));}
  }
  assert.deepEqual(traversed,priority.map(f=>f.fingerprint));assert.equal(new Set(traversed).size,500);assert.ok(await next.isDisabled());
  await prev.click();assert.match(await status.textContent(),/Showing 451–475 of 500/);
  await order.selectOption('report');assert.deepEqual(await ids(),report.findings.slice(0,25).map(f=>f.fingerprint));assert.match(await status.textContent(),/Showing 1–25/);
  await severity.selectOption('high');const highs=report.findings.filter(f=>f.severity==='high');assert.ok(highs.length>0);assert.deepEqual(await ids(),highs.map(f=>f.fingerprint));
  assert.match(await status.textContent(),new RegExp((500-highs.length)+' findings excluded by filters'));
  await rule.selectOption('unknown-tool');assert.match(await results.textContent(),/No findings match these filters/);assert.match(await status.textContent(),/Showing 0 of 0 matches.*500 retained.*500 findings excluded by filters/);
  assert.ok(await rows.count()===0);assert.equal(await page.locator('.summary-strip > div').filter({hasText:'REVIEW PRIORITY'}).locator('strong').textContent(),'100/100');
  // Baseline and export remain full original report despite an empty filtered view.
  await page.getByRole('button',{name:'Pin as baseline'}).click();assert.match(await page.locator('.setting-row').filter({hasText:'Baseline rule fingerprints'}).textContent(),/500/);
  await page.getByRole('button',{name:'Preview redacted report'}).click();const rendered=await page.getByLabel('Exact redacted JSON').textContent();assert.deepEqual(JSON.parse(rendered),report);assert.ok(!rendered.includes(marker));
  const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Download reviewed JSON'}).click();const download=await downloadEvent;assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),report);
  await reset.click();assert.equal(await rows.count(),25);assert.deepEqual(await ids(),priority.slice(0,25).map(f=>f.fingerprint));
  const target=priority.find(f=>f.severity==='low');await query.focus();await page.keyboard.type(target.fingerprint.toUpperCase());
  assert.deepEqual(await ids(),[target.fingerprint]);assert.match(await status.textContent(),/Showing 1 of 1 match.*499 findings excluded/);
  assert.ok(await query.evaluate(el=>el===document.activeElement),'typing results does not steal keyboard focus');
  await query.fill('TOKEN_NOT_IN_REPORT');assert.match(await results.textContent(),/No findings match these filters/);await reset.click();
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:850});
   assert.ok(await results.evaluate(el=>el.scrollWidth<=el.clientWidth),'findings panel does not clip at '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'page does not overflow at '+width);
   for(const control of [query,severity,rule,order]){const box=await control.boundingBox();assert.ok(box&&box.width>90&&box.height>=(width<480?44:36));}
  }
  assert.ok(!(await page.content()).includes(marker));
  await severity.selectOption('critical');assert.match(await status.textContent(),/Showing 0 of 0 matches/);
  const small={mcpServers:{fictional:{tools:[{name:'read_ticket',scope:'fixture'},{name:'update_ticket',scope:'fixture'}]}}};
  const second=await runReview(small);assert.equal(second.findings.length,1);assert.equal(await query.inputValue(),'');assert.equal(await severity.inputValue(),'all');assert.equal(await rule.inputValue(),'all');assert.equal(await order.inputValue(),'severity');assert.match(await status.textContent(),/Showing 1 of 1 match.*1 retained/);
  const empty=await runReview({mcpServers:{}});assert.equal(empty.findings.length,0);assert.match(await results.textContent(),/No retained rule matches.*not evidence that the configuration is safe/);assert.equal(await query.count(),0);
  assert.deepEqual(posts,['/api/config-review','/api/config-review','/api/config-review']);assert.deepEqual(attempts,[]);assert.deepEqual(errors,[]);assert.equal(connections,0);assert.equal(requests,0);await context.close();
 }finally{
  if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));
 }
});
