import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
import {projectCodexToml} from '../tools/codex-config-projection.mjs';

const browserPath=()=>[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));
const marker='FICTIONAL_PRIVATE_BROWSER_TOML';
test('native TOML inventory is explicit, local, count-only, downloadable, responsive and independent of existing JSON review',{timeout:90000},async()=>{
 let server,browser,connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 try{
  server=await start(0);const base='http://127.0.0.1:'+server.address().port;
  const executablePath=browserPath();assert.ok(executablePath,'Set CHROME_PATH to an installed Chromium-family browser.');
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block',acceptDownloads:true});
  const attempts=[],posts=[],errors=[];
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/')||url.startsWith('data:')||url.startsWith('blob:')||url==='about:blank')return route.continue();attempts.push(url);return route.abort();});
  const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(r.method()==='POST')posts.push({path:new URL(r.url()).pathname,type:r.headers()['content-type']});});
  await page.goto(base);
  const input=page.locator('#config-json'),scan=page.getByRole('button',{name:'Run static review'});
  await page.getByRole('button',{name:'Load fictional example',exact:true}).click();await scan.click();
  await page.getByRole('heading',{name:'Review results'}).waitFor();await page.getByRole('button',{name:'Pin as baseline'}).click();await page.getByRole('button',{name:'Preview redacted report'}).click();
  const exact=await page.getByLabel('Exact redacted JSON').textContent(),priority=await page.locator('.config-results .summary-strip').textContent();
  assert.equal(await input.inputValue(),'');
  const panel=page.locator('details.codex-inventory'),summary=panel.locator(':scope > summary'),editor=panel.getByLabel('SANITIZED MCP-ONLY TOML'),button=panel.getByRole('button',{name:'Run Codex inventory'}),choose=panel.getByLabel('Choose TOML excerpt'),clear=panel.getByRole('button',{name:'Clear TOML inventory'}),result=panel.getByRole('region',{name:'Declaration inventory'});
  assert.equal(await panel.getAttribute('open'),null);assert.equal(await editor.isVisible(),false);await summary.click();assert.ok(await button.isDisabled());assert.equal(posts.length,1);
  const raw=(await readFile(new URL('../docs/examples/codex-mcp.toml',import.meta.url),'utf8')).replace('https://example.invalid/FICTIONAL_PRIVATE_ENDPOINT','http://127.0.0.1:'+sentinel.address().port+'/'+marker);
  const expected=projectCodexToml(raw);
  await choose.setInputFiles({name:marker+'.toml',mimeType:'application/toml',buffer:Buffer.from(raw)});
  await panel.getByRole('status').filter({hasText:'TOML excerpt loaded'}).waitFor();assert.equal(posts.length,1,'file selection is not submission');
  await button.focus();const response=page.waitForResponse(r=>r.url()===base+'/api/codex-config'&&r.request().method()==='POST');await page.keyboard.press('Enter');const res=await response;
  assert.equal(res.status(),200);assert.deepEqual(await res.json(),expected);await result.waitFor();
  assert.ok(await result.getByRole('heading',{name:'Declaration inventory'}).evaluate(el=>el===document.activeElement),'keyboard activation moves focus to results');
  assert.equal(await editor.inputValue(),'');assert.match(await result.textContent(),/No effective settings.*not a risk or compatibility verdict/);
  assert.equal(await result.locator('.codex-count-summary dd').allTextContents().then(a=>a.join(',')),'3,2,1');
  await result.locator('details.codex-inventory-counts>summary').click();assert.match(await result.textContent(),/Empty allow-lists\s*1/);assert.match(await result.textContent(),/Header helper declared\s*1/);
  const exported=page.waitForEvent('download');await result.getByRole('button',{name:'Download count-only TOML inventory'}).click();
  const download=await exported;const saved=JSON.parse(await readFile(await download.path(),'utf8'));assert.deepEqual(saved,expected);assert.ok(!Object.hasOwn(saved,'score'));assert.ok(!Object.hasOwn(saved,'findings'));
  assert.doesNotMatch(await panel.textContent(),/FICTIONAL_PRIVATE|fictional-runtime|fictional\.local|127\.0\.0\.1/);
  assert.doesNotMatch(await page.content(),new RegExp(marker));assert.equal(await page.getByLabel('Exact redacted JSON').textContent(),exact);assert.equal(await page.locator('.config-results .summary-strip').textContent(),priority);
  assert.deepEqual(posts,[{path:'/api/config-review',type:'application/json'},{path:'/api/codex-config',type:'application/toml'}]);
  for(const width of [1280,375]){
   await page.setViewportSize({width,height:850});assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
   for(const control of [summary,result.locator('details.codex-inventory-counts>summary'),result.getByRole('button',{name:'Download count-only TOML inventory'})]){const box=await control.boundingBox();assert.ok(box&&box.width>80&&box.height>=(width<480?44:31));}
  }
  // Invalid UTF-8 and oversized local files are not sent. Malformed native data gets a fixed error from the worker.
  await choose.setInputFiles({name:marker+'.toml',mimeType:'application/toml',buffer:Buffer.from([0xff])});await panel.getByRole('alert').waitFor();assert.match(await panel.getByRole('alert').textContent(),/not valid UTF-8/);assert.equal(await result.count(),0);
  await choose.setInputFiles({name:marker+'.toml',mimeType:'application/toml',buffer:Buffer.alloc(65537,120)});await panel.getByRole('alert').waitFor();assert.match(await panel.getByRole('alert').textContent(),/65,536/);assert.equal(posts.length,2);
  await editor.fill('[mcp_servers.fixture]\ncommand="'+marker);await button.click();await panel.getByRole('alert').waitFor();assert.match(await panel.getByRole('alert').textContent(),/Unsupported or invalid/);assert.doesNotMatch(await panel.getByRole('alert').textContent(),new RegExp(marker));
  await clear.click();assert.equal(await editor.inputValue(),'');assert.equal(await result.count(),0);assert.equal(await panel.getByRole('alert').count(),0);
  // Delayed file reads cannot resurrect a cleared or replaced draft.
  await page.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){const self=this;if(self.name!=='delayed.toml')return original.call(self);return new Promise(resolve=>{window.finishCodexFile=()=>resolve(original.call(self));});};});
  await choose.setInputFiles({name:'delayed.toml',mimeType:'application/toml',buffer:Buffer.from(raw)});await page.waitForFunction(()=>typeof window.finishCodexFile==='function');await clear.click();await page.evaluate(()=>window.finishCodexFile());await page.waitForFunction(()=>document.querySelector('#codex-toml').value==='');
  assert.equal(await button.isDisabled(),true);
  await panel.getByRole('button',{name:'Load fictional TOML example'}).click();await button.click();await result.waitFor();assert.deepEqual(await result.locator('.codex-count-summary dd').allTextContents(),['2','1','1']);
  await clear.click();assert.equal(await result.count(),0);assert.equal(await editor.inputValue(),'');
  assert.deepEqual(posts.map(p=>p.path),['/api/config-review','/api/codex-config','/api/codex-config','/api/codex-config']);
  assert.deepEqual(attempts,[]);assert.deepEqual(errors,[]);assert.equal(connections,0);assert.equal(requests,0);assert.equal(await page.getByLabel('Exact redacted JSON').textContent(),exact);
  await context.close();
 }finally{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));}
});
