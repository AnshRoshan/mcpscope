import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){
 const paths=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=paths.find(p=>p&&existsSync(p));if(!path)throw Error('Set CHROME_PATH to an installed Chromium browser.');return path;
}
const customServer='SYNTHETIC_ONLY_OLD_SERVER',customScope='SYNTHETIC_ONLY_OLD_SCOPE',rawSecret='SYNTHETIC_ONLY_RAW_ENV_VALUE',customExtra='SYNTHETIC_ONLY_FILE_EXTRA',fileName='SYNTHETIC_ONLY_PRIVATE_FILENAME.json';
const configA={mcpServers:{fixture:{tools:[{name:'read_email',scope:'mail'},{name:'send_message'}]},[customServer]:{env:{DEMO_TOKEN:rawSecret},tools:[{name:'read_file',scope:customScope}]}}};
const configB={mcpServers:{fixture:{tools:[{name:'read_email',scope:'mail'},{name:'write_file'}]}}};
const upload=(buffer,name=fileName)=>({name,mimeType:'application/json',buffer});

test('real worker browser journey downloads, reloads and imports a saved baseline without retaining the report',{timeout:60000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'}),page=await context.newPage();const errors=[],blocked=[],responses=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url()===base+'/api/config-baseline')responses.push(r.status());});
  // No API interception: every local request continues to the actual Node listener/worker.
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base+'/'))return route.continue();blocked.push(url);return route.abort();});
  page.setDefaultTimeout(8000);await page.goto(base);
  const panel=page.getByRole('region',{name:'Saved comparison baseline'}),picker=panel.getByLabel('Load saved baseline'),status=panel.getByRole('status');
  async function scan(config){
   await page.locator('#config-json').fill(JSON.stringify(config));const done=page.waitForResponse(r=>r.url()===base+'/api/config-review'&&r.request().method()==='POST');await page.getByRole('button',{name:'Run static review'}).click();const response=await done;assert.equal(response.status(),200);const report=await response.json();await page.getByRole('heading',{name:'Review results'}).waitFor();return report;
  }
  async function load(buffer,expectedStatus){
   const pending=page.waitForResponse(r=>r.url()===base+'/api/config-baseline'&&r.request().method()==='POST');await picker.setInputFiles(upload(buffer));const response=await pending;assert.equal(response.status(),expectedStatus);assert.deepEqual(response.request().postDataBuffer(),buffer,'exact supplied bytes sent only to local worker');assert.equal(await picker.inputValue(),'');return response.json();
  }
  const metric=label=>page.getByText(label,{exact:true}).locator('..').locator('strong');
  const original=await scan(configA);assert.ok(original.findings.length>0);assert.ok(JSON.stringify(original).includes(customServer));assert.ok(JSON.stringify(original).includes(customScope));assert.ok(!JSON.stringify(original).includes(rawSecret));
  await page.getByRole('button',{name:'Preview redacted report'}).click();const preview=page.getByLabel('Exact redacted JSON');assert.deepEqual(JSON.parse(await preview.textContent()),original);
  const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download reviewed JSON'}).click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),'mcpscope-static-review.json');const downloaded=await readFile(await download.path());assert.deepEqual(JSON.parse(downloaded.toString('utf8')),original);
  await page.reload();assert.match(await panel.innerText(),/No baseline loaded/);assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);
  const projection=await load(downloaded,200);const expected={schemaVersion:original.schemaVersion,rulesVersion:original.rulesVersion,score:original.score,fingerprints:original.findings.map(f=>f.fingerprint),truncated:original.coverage.truncated};assert.deepEqual(projection,expected);
  await panel.getByText('Baseline rule fingerprints',{exact:true}).waitFor();assert.match(await status.textContent(),/Saved baseline loaded/);assert.equal(Number(await metric('Baseline rule fingerprints').textContent()),expected.fingerprints.length);assert.equal(await metric('Baseline priority').textContent(),`${original.score}/100`);
  for(const value of [customServer,customScope,rawSecret,fileName,customExtra]){assert.ok(!JSON.stringify(projection).includes(value));assert.ok(!(await page.locator('body').innerText()).includes(value));}
  const current=await scan(configB);await page.getByRole('heading',{name:'Configuration drift since baseline'}).waitFor();const before=new Set(expected.fingerprints),after=new Set(current.findings.map(f=>f.fingerprint));const newCount=[...after].filter(f=>!before.has(f)).length,removed=[...before].filter(f=>!after.has(f)).length;assert.ok(newCount>0&&removed>0);
  async function unchangedDrift(){assert.equal(Number(await metric('New rule fingerprints').textContent()),newCount);assert.equal(Number(await metric('Resolved rule fingerprints').textContent()),removed);assert.equal(Number(await metric('Priority change').textContent()),current.score-original.score);assert.equal(Number(await metric('Baseline rule fingerprints').textContent()),expected.fingerprints.length);}
  await unchangedDrift();
  // A structurally valid edited artifact may contain arbitrary freeform fields. Only the projection returns.
  const edited=JSON.parse(downloaded.toString('utf8'));edited.extra={marker:customExtra};edited.coverage.analyzed=customExtra;edited.findings[0].title=customExtra;edited.triples[0].resource=customExtra;
  const editedProjection=await load(Buffer.from(JSON.stringify(edited)),200);assert.deepEqual(editedProjection,expected);await page.waitForFunction(()=>document.querySelector('#saved-baseline-heading')?.parentElement?.textContent.includes('Saved baseline loaded'));await unchangedDrift();assert.ok(!JSON.stringify(editedProjection).includes(customExtra));assert.ok(!(await page.locator('body').innerText()).includes(customExtra));
  for(const bad of [Buffer.from(JSON.stringify({...edited,rulesVersion:'99.0.0'})),Buffer.from('{"secret":"'+customExtra),Buffer.from(JSON.stringify({...edited,score:101}))]){
   const rejection=await load(bad,400);assert.ok(!JSON.stringify(rejection).includes(customExtra));const alert=panel.getByRole('alert');await alert.waitFor();assert.match(await alert.textContent(),/Previous baseline retained/);await unchangedDrift();
  }
  await page.getByRole('button',{name:'Preview redacted report'}).click();const currentPreview=JSON.parse(await page.getByLabel('Exact redacted JSON').textContent());assert.deepEqual(currentPreview,current);for(const value of [customServer,customScope,rawSecret,fileName,customExtra]){assert.ok(!JSON.stringify(currentPreview).includes(value));assert.ok(!(await page.locator('body').innerText()).includes(value));}
  assert.deepEqual(responses,[200,200,400,400,400]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.deepEqual(await context.cookies(),[]);await page.reload();assert.match(await panel.innerText(),/No baseline loaded/);assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  await context.close();
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
