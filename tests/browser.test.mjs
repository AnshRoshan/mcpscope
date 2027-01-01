import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser. No browser download is performed by this test.');
 return path;
}
const configSecret='SYNTHETIC_CONFIG_CANARY_NOT_REAL';
const captureSecret='SYNTHETIC_CAPTURE_CANARY_NOT_REAL';
const initialConfig={mcpServers:{workspace:{command:'DO_NOT_EXECUTE_BROWSER_CANARY',url:'https://fixture.invalid/never-contact',env:{DEMO_TOKEN:configSecret},tools:[{name:'read_email',scope:'mailbox'},{name:'send_message',scope:'channel'}]}}};
const reducedConfig={mcpServers:{workspace:{tools:[{name:'read_email',scope:'mailbox'}]}}};
const captureText=[
 {timestamp:'2027-01-01T00:00:00Z',message:{jsonrpc:'2.0',id:1,method:'tools/list'}},
 {timestamp:'2027-01-01T00:00:01Z',message:{jsonrpc:'2.0',id:1,result:{tools:[
  {name:'read_email',description:'Read a synthetic mailbox',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}},
  {name:'unlisted_tool',description:'A fictional tool with invalid schema',inputSchema:{type:'impossible'}}
 ]}}},
 {timestamp:'2027-01-01T00:00:02Z',message:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_email',arguments:{access_token:captureSecret}}}},
 {timestamp:'2027-01-01T00:00:02.050Z',message:{jsonrpc:'2.0',id:2,result:{structuredContent:{count:'wrong'}}}},
 {message:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'unlisted_tool'}}}
].map(JSON.stringify).join('\n');

test('integrated browser journey: static preflight, recorded evidence, export, and retained-state boundaries',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const blocked=[],requests=[],errors=[];
  await context.route('**/*',async route=>{const url=route.request().url();if(url.startsWith(base+'/')||url==='about:blank'||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();blocked.push(url);return route.abort();});
  page.on('request',r=>requests.push({method:r.method(),url:r.url()}));
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused to execute|Refused to connect/i.test(m.text()))errors.push(m.text());});
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const visible=async(locator)=>{await locator.waitFor({state:'visible'});return locator.textContent();};
  const importCapture=async(text=captureText,name='Recorded fixture')=>{
   await page.locator('.top-actions button').click();
   const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.locator('#capture-name').fill(name);
   await modal.locator('#capture-text').fill(text);
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   await modal.waitFor({state:'hidden'});
   await visible(page.getByRole('heading',{name:'Traffic',exact:true}));
  };
  const readDownload=async button=>{const event=page.waitForEvent('download');await button.click();const download=await event;return readFile(await download.path(),'utf8');};

  await page.goto(base);
  await visible(page.getByRole('heading',{name:'Configuration review'}));
  assert.equal(await page.locator('.side-empty').textContent(),'No captures imported');
  const beforeIdle=requests.length;await page.waitForTimeout(300);assert.equal(requests.length,beforeIdle,'idle workspace must not poll');

  const editor=page.locator('#config-json');
  await editor.fill(JSON.stringify(initialConfig));
  await page.getByRole('button',{name:'Run static review'}).click();
  await visible(page.getByRole('heading',{name:'Review results'}));
  assert.equal(await editor.inputValue(),'','successful scan releases editor contents');
  assert.match(await page.locator('.config-findings').textContent(),/Untrusted content to write-capable tool/);
  assert.match(await page.locator('.config-findings').textContent(),/Remote server with unverified authorization/);
  await page.getByRole('button',{name:'Pin as baseline'}).click();
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const configPreview=await visible(page.locator('.config-preview'));
  const configReport=JSON.parse(configPreview);
  assert.ok(configReport.credentialRefs.some(r=>r.name==='DEMO_TOKEN'));
  assert.ok(!configPreview.includes(configSecret));
  assert.ok(!configPreview.includes('DO_NOT_EXECUTE_BROWSER_CANARY'));
  const configDownload=await readDownload(page.getByRole('button',{name:'Download reviewed JSON'}));
  assert.deepEqual(JSON.parse(configDownload),configReport);

  await importCapture();
  await visible(page.getByText('schema note',{exact:true}));
  const callRow=page.locator('.traffic-table tbody tr').filter({hasText:'50 ms'});
  assert.equal(await callRow.count(),1);
  await callRow.click();
  const drawer=page.locator('.detail-drawer');
  assert.match(await visible(drawer),/OUTPUT REVIEW NOTE/);
  await drawer.getByRole('button',{name:'Request',exact:true}).click();
  const requestPreview=await visible(drawer.locator('.json-view'));
  assert.match(requestPreview,/\[REDACTED\]/);
  assert.ok(!requestPreview.includes(captureSecret));
  await drawer.getByRole('button',{name:'Close details'}).click();

  await nav('Tools').click();
  assert.match(await visible(page.locator('.tool-list')),/unlisted_tool/);
  await page.locator('.tool-item').filter({hasText:'unlisted_tool'}).locator('summary').click();
  assert.match(await visible(page.locator('.tool-expanded').filter({hasText:'JSON-SCHEMA-2020-12'})),/JSON-SCHEMA-2020-12/);

  await nav('Metrics').click();
  assert.match(await visible(page.locator('.data-table')),/50 ms/);
  await nav('Config review').click();
  await visible(page.getByRole('heading',{name:'Review results'}));
  const crossCheck=page.locator('.config-results').getByText('Matching names',{exact:true}).locator('..');
  assert.match(await visible(crossCheck),/1\s*\/\s*2/);
  assert.match(await visible(page.locator('.config-results').getByText('Names without declaration match',{exact:true}).locator('..')),/unlisted_tool/);

  await editor.fill(JSON.stringify(reducedConfig));
  await page.getByRole('button',{name:'Run static review'}).click();
  await visible(page.getByRole('heading',{name:'Review results'}));
  assert.match(await visible(page.getByText('Resolved rule fingerprints',{exact:true}).locator('..')),/[1-9][0-9]*/);
  assert.match(await visible(page.getByText('Priority change',{exact:true}).locator('..')),/-[1-9][0-9]*/);

  await nav('Traffic').click();
  await page.getByRole('button',{name:'Preview export'}).click();
  const exportModal=page.getByRole('dialog',{name:'Preview redacted export'});
  const capturePreview=await visible(exportModal.locator('.export-preview'));
  const capture=JSON.parse(capturePreview);
  assert.equal(capture.capture.frameCount,3);
  assert.equal(capture.frames.length,3);
  assert.ok(!capturePreview.includes(captureSecret));
  assert.match(capturePreview,/\[REDACTED\]/);
  const captureDownload=await readDownload(exportModal.getByRole('button',{name:'Download redacted JSON'}));
  assert.deepEqual(JSON.parse(captureDownload),capture);

  await nav('Tools').click();
  await page.getByRole('button',{name:'Pin snapshot'}).click();
  await visible(page.getByRole('heading',{name:'Diff',exact:true}));
  const changedSurface=JSON.stringify({tools:[{name:'read_email',description:'Changed synthetic interface',inputSchema:{type:'object',properties:{query:{type:'string'}},required:['query']},outputSchema:{type:'object',properties:{count:{type:'integer'}},required:['count']}}]});
  await importCapture(changedSurface,'Changed fixture');
  await nav('Tools').click();
  await page.getByRole('button',{name:'Pin snapshot'}).click();
  await visible(page.getByRole('heading',{name:'Diff',exact:true}));
  await page.locator('#diff-a').selectOption({index:1});
  await page.locator('#diff-b').selectOption({index:2});
  const surfaceDrift=await visible(page.locator('.diff-results'));
  assert.match(surfaceDrift,/inputSchema.query became required/);
  assert.match(surfaceDrift,/unlisted_tool/);
  assert.match(surfaceDrift,/potentially breaking/);

  await nav('Config review').click();
  const postCount=()=>requests.filter(r=>r.method==='POST'&&r.url.endsWith('/api/config-review')).length;
  const beforeOversize=postCount();
  await editor.fill('x'.repeat(200001));
  await page.getByRole('button',{name:'Run static review'}).click();
  assert.match(await visible(page.getByRole('alert')),/exceeds 200 KB/);
  assert.equal(postCount(),beforeOversize,'oversize configuration must not be sent');
  await page.getByRole('button',{name:'Clear configuration review'}).click();
  assert.equal(await editor.inputValue(),'');
  assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);

  await page.locator('.top-actions button').click();
  const fileModal=page.getByRole('dialog',{name:'Import capture'});
  const beforeCapturePosts=requests.filter(r=>r.method==='POST'&&r.url.endsWith('/api/capture')).length;
  await fileModal.locator('#capture-file').setInputFiles({name:'oversize.jsonl',mimeType:'application/json',buffer:Buffer.alloc(1048577,120)});
  assert.match(await visible(fileModal.getByRole('alert')),/exceeds 1 MiB/);
  assert.equal(requests.filter(r=>r.method==='POST'&&r.url.endsWith('/api/capture')).length,beforeCapturePosts);
  await fileModal.locator('#capture-name').fill('Unsubmitted fixture');
  await fileModal.locator('#capture-text').fill('x'.repeat(1048577));
  await fileModal.getByRole('button',{name:'Import capture',exact:true}).click();
  assert.match(await visible(fileModal.getByRole('alert')),/Capture exceeds 1 MiB/);
  assert.equal(requests.filter(r=>r.method==='POST'&&r.url.endsWith('/api/capture')).length,beforeCapturePosts);
  await fileModal.locator('#capture-text').fill('invalid JSON SYNTHETIC_UNSUBMITTED_ONLY');
  await fileModal.getByRole('button',{name:'Import capture',exact:true}).click();
  const parseError=await visible(fileModal.getByRole('alert'));
  assert.match(parseError,/Capture could not be reviewed/);
  assert.ok(!parseError.includes('SYNTHETIC_UNSUBMITTED_ONLY'));
  await fileModal.getByRole('button',{name:'Cancel'}).click();
  await page.locator('.top-actions button').click();
  assert.equal(await fileModal.locator('#capture-name').inputValue(),'','canceled capture name must not be retained');
  assert.equal(await fileModal.locator('#capture-text').inputValue(),'','canceled capture text must not be retained');
  assert.equal(await fileModal.getByRole('alert').count(),0);
  await fileModal.locator('#capture-name').fill('Escape fixture');
  await fileModal.locator('#capture-text').fill('SYNTHETIC_ESCAPE_ONLY');
  await page.keyboard.press('Escape');
  await fileModal.waitFor({state:'hidden'});
  await page.locator('.top-actions button').click();
  assert.equal(await fileModal.locator('#capture-name').inputValue(),'');
  assert.equal(await fileModal.locator('#capture-text').inputValue(),'');
  await fileModal.getByRole('button',{name:'Cancel'}).click();

  await nav('Settings').click();
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Clear capture workspace'}).click();
  await visible(page.getByText('No captures imported',{exact:true}));
  await importCapture();
  await nav('Config review').click();
  await editor.fill(JSON.stringify(initialConfig));
  await page.getByRole('button',{name:'Run static review'}).click();
  await visible(page.getByRole('heading',{name:'Review results'}));
  await page.reload();
  await visible(page.getByRole('heading',{name:'Configuration review'}));
  await visible(page.getByText('No captures imported',{exact:true}));
  assert.equal(await editor.inputValue(),'');
  assert.equal(await page.getByRole('heading',{name:'Review results'}).count(),0);
  // A returning user can try a consent-free fictional example without a real MCP server.
  await page.getByRole('button',{name:'Load fictional example',exact:true}).click();
  assert.match(await editor.inputValue(),/example_workspace/);
  await page.getByRole('button',{name:'Run static review'}).click();
  await visible(page.getByRole('heading',{name:'Review results'}));
  await page.locator('.top-actions button').click();
  await fileModal.getByRole('button',{name:'Load fictional example'}).click();
  assert.equal(await fileModal.locator('#capture-name').inputValue(),'Fictional example');
  await fileModal.getByRole('button',{name:'Import capture',exact:true}).click();
  await fileModal.waitFor({state:'hidden'});
  await visible(page.getByRole('heading',{name:'Traffic',exact:true}));
  await nav('Metrics').click();
  assert.match(await visible(page.locator('.data-table')),/UNRESOLVED/);
  assert.match(await visible(page.locator('.data-table')),/unexpected_lookup/);
  await nav('Traffic').click();
  await page.getByRole('button',{name:'Preview export'}).click();
  const sampleExport=JSON.parse(await visible(exportModal.locator('.export-preview')));
  assert.ok(sampleExport.inspection&&Array.isArray(sampleExport.resultIssues));
  assert.ok(sampleExport.metrics.some(m=>m.tool==='unexpected_lookup'&&m.matched===0&&m.meanOut===null));
  await exportModal.getByRole('button',{name:'Close export'}).click();

  // A stale asynchronous file read must not overwrite a newer pasted draft.
  await page.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=async function(){if(this.name.startsWith('slow-fixture'))await new Promise(r=>setTimeout(r,250));return original.call(this);};});
  await nav('Config review').click();
  await page.getByLabel('Choose configuration JSON').setInputFiles({name:'slow-fixture.json',mimeType:'application/json',buffer:Buffer.from('{"stale":true}')});
  await editor.fill(JSON.stringify(reducedConfig));
  await page.waitForTimeout(400);
  assert.equal(await editor.inputValue(),JSON.stringify(reducedConfig),'older configuration file must not overwrite newer paste');
  await page.locator('.top-actions button').click();
  await fileModal.locator('#capture-file').setInputFiles({name:'slow-fixture.jsonl',mimeType:'application/json',buffer:Buffer.from('{"stale":true}')});
  await fileModal.locator('#capture-text').fill('{"tools":[]}');
  await page.waitForTimeout(400);
  assert.equal(await fileModal.locator('#capture-text').inputValue(),'{"tools":[]}','older capture file must not overwrite newer draft');
  await fileModal.getByRole('button',{name:'Cancel'}).click();

  // The local workflow remains usable at mobile widths without page-wide clipping.
  for(const width of [390,360]){
   await page.setViewportSize({width,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'configuration page must fit viewport');
   await page.getByRole('button',{name:'Open navigation'}).click();
   await nav('Traffic').click();
   await visible(page.getByRole('heading',{name:'Traffic',exact:true}));
   await page.locator('.sidebar').waitFor({state:'hidden'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'traffic table must scroll internally');
   await page.locator('.top-actions button').click();
   assert.ok(await page.evaluate(()=>document.querySelector('.import-modal').getBoundingClientRect().width<=innerWidth));
   await fileModal.getByRole('button',{name:'Cancel'}).click();
   await page.getByRole('button',{name:'Open navigation'}).click();
   await nav('Config review').click();
  }
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  assert.deepEqual(await context.cookies(),[]);
  assert.deepEqual(blocked,[],'browser attempted an outbound page request');
  assert.deepEqual(errors,[],'browser runtime/CSP errors');
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
