import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

const nameA='sk-SYNTHETIC_ONLY_ALPHA_123456';
const nameB='sk-SYNTHETIC_ONLY_BRAVO_654321';
const visibleName='read_visible';
const schema={type:'object',properties:{value:{type:'integer'}},required:['value']};
const tool=name=>({name,inputSchema:{type:'object'},outputSchema:schema});
const ts='2027-01-01T00:00:00.000Z';
const row=(message,time=ts)=>({timestamp:time,message});
const call=(id,name)=>({jsonrpc:'2.0',...(id===null?{}:{id}),method:'tools/call',params:{name}});
const result=(id,value)=>({jsonrpc:'2.0',id,result:{structuredContent:{value}}});
const captureText=[
 row({jsonrpc:'2.0',id:1,method:'tools/list'}),
 row({jsonrpc:'2.0',id:1,result:{tools:[tool(nameA),tool(nameB),tool(visibleName)]}}),
 row(call(2,nameA)),row(result(2,'fictional-invalid'),'2027-01-01T00:00:00.020Z'),
 row(call(3,nameB)),row(result(3,'fictional-invalid'),'2027-01-01T00:00:00.900Z'),
 row(call(4,visibleName)),row(result(4,42),'2027-01-01T00:00:00.040Z'),
 row(call(null,nameA))
].map(JSON.stringify).join('\n');

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
async function withPage(work){
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],blocked=[];
  await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(base+'/'))return r.continue();blocked.push(url);return r.abort()});
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(base);
  const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
  const importCapture=async(name,text)=>{
   await page.locator('.top-actions button').click();
   const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.locator('#capture-name').fill(name);
   await modal.locator('#capture-text').fill(text);
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   await modal.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
  };
  const previewExport=async()=>{
   await page.getByRole('button',{name:'Preview export'}).click();
   const modal=page.getByRole('dialog',{name:'Preview redacted export'});
   const value=await modal.locator('.export-preview').textContent();
   assert.ok(!value.includes(nameA)&&!value.includes(nameB),'names must be masked before export');
   await modal.getByRole('button',{name:'Close export'}).click();
   return JSON.parse(value);
  };
  await work({page,nav,importCapture,previewExport});
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
}

test('masked names do not participate in exact configuration name matching or output schema attribution',{timeout:60000},()=>withPage(async({page,nav,importCapture,previewExport})=>{
 await importCapture('Distinct fictional names',captureText);
 const maskedRows=page.locator('.traffic-table tbody tr').filter({hasText:'[REDACTED]'});
 assert.equal(await maskedRows.count(),3,'two recorded calls and one notification are retained');
 await maskedRows.first().click();
 const drawer=page.getByRole('dialog',{name:'Frame details'});
 assert.match(await drawer.textContent(),/Output validation skipped: masked tool name cannot be attributed to a schema/);
 await drawer.getByRole('button',{name:'Close details'}).click();
 const exported=await previewExport();
 assert.equal(exported.resultIssues.filter(i=>/masked tool name/.test(i.message)).length,2);
 assert.ok(exported.resultIssues.every(i=>i.tool==='[REDACTED]'));
 assert.equal(exported.capture.tools.filter(t=>t.name==='[REDACTED]').length,2,'masked distinct definitions remain separate evidence');
 await nav('Config review').click();
 await page.locator('#config-json').fill(JSON.stringify({mcpServers:{fixture:{tools:[{name:'[REDACTED]',scope:'fictional'},{name:visibleName,scope:'fictional'}]}}}));
 await page.getByRole('button',{name:'Run static review'}).click();
 await page.getByRole('heading',{name:'Review results'}).waitFor();
 const results=page.locator('.config-results');
 assert.match(await results.textContent(),/Masked tool names cannot establish identity.*2 observed definitions/);
 assert.match(await results.getByText('Matching names',{exact:true}).locator('..').textContent(),/1\s*\/\s*1/);
 assert.equal(await results.getByRole('heading',{name:'Names without declaration match'}).count(),0);
}));

test('masked calls are excluded from named metrics but retained as redacted traffic and reported in export coverage',{timeout:60000},()=>withPage(async({page,nav,importCapture,previewExport})=>{
 await importCapture('Distinct fictional names',captureText);
 assert.equal(await page.locator('.traffic-table tbody tr').count(),5);
 await nav('Metrics').click();
 assert.match(await page.locator('.warning-note').textContent(),/2 recorded calls with masked tool names are excluded/);
 const table=page.locator('.data-table');
 assert.equal(await table.locator('tbody tr').count(),1,'no aggregation of unrelated masked names');
 assert.match(await table.textContent(),/read_visible.*40 ms/);
 assert.doesNotMatch(await table.textContent(),/\[REDACTED\]|900 ms|20 ms/);
 await nav('Traffic').click();
 const exported=await previewExport();
 assert.equal(exported.metricsCoverage.maskedCallsExcluded,2);
 assert.equal(exported.metrics.length,1);assert.equal(exported.metrics[0].tool,visibleName);
 assert.equal(exported.metrics[0].calls,1);
 assert.equal(exported.frames.length,5);assert.equal(exported.frames.filter(f=>f.toolName==='[REDACTED]').length,3);
 assert.equal(exported.frames.filter(f=>f.toolName==='[REDACTED]'&&f.status==='notification').length,1);
}));

test('single same-masked-label snapshots are uncertain, not a proof of unchanged tool identity',{timeout:60000},()=>withPage(async({page,nav,importCapture})=>{
 await importCapture('Single fictional before',JSON.stringify({tools:[tool(nameA)]}));
 await nav('Tools').click();await page.getByRole('button',{name:'Pin snapshot'}).click();
 await importCapture('Single fictional after',JSON.stringify({tools:[tool(nameB)]}));
 await nav('Tools').click();await page.getByRole('button',{name:'Pin snapshot'}).click();
 await page.locator('#diff-a').selectOption({index:1});await page.locator('#diff-b').selectOption({index:2});
 const diff=page.locator('.diff-results'),text=await diff.textContent();
 assert.match(text,/Masked tool names cannot establish identity/);
 assert.equal(await diff.getByText('No structural changes found',{exact:true}).count(),0,'identical redacted labels cannot establish unchanged identity');
 assert.match(text,/0 potentially breaking/);
 assert.ok(await diff.locator('.change-row').count()>0,'masked identity uncertainty remains visible as a row');
 assert.match(await diff.locator('.change-row').textContent(),/masked|cannot reliably pair|identity/i);
 assert.ok(!text.includes(nameA)&&!text.includes(nameB));
}));

test('masked-key marker names and known credential query URLs remain uncertain and absent from named metrics/export secrets',{timeout:60000},()=>withPage(async({page,nav,importCapture,previewExport})=>{
 const marker='[REDACTED KEY 2]',url='https://fixture.invalid/?access%5Ftoken=SYNTHETIC_QUERY_CANARY';
 const rows=[row({jsonrpc:'2.0',id:1,method:'tools/list'}),row({jsonrpc:'2.0',id:1,result:{tools:[tool(marker),tool(visibleName)]}}),
  row({...call(2,marker),params:{name:marker,arguments:{url}}}),row(result(2,'bad'),'2027-01-01T00:00:00.020Z'),
  row(call(3,visibleName)),row(result(3,42),'2027-01-01T00:00:00.040Z')];
 await importCapture('Synthetic query fixture',rows.map(JSON.stringify).join('\n'));
 const exported=await previewExport();
 assert.equal(exported.metricsCoverage.maskedCallsExcluded,1);assert.deepEqual(exported.metrics.map(x=>x.tool),[visibleName]);
 assert.equal(exported.frames[1].request.params.arguments.url,'[REDACTED]');
 assert.match(exported.resultIssues[0].message,/masked tool name/);assert.doesNotMatch(JSON.stringify(exported),/SYNTHETIC_QUERY_CANARY/);
 await nav('Metrics').click();assert.match(await page.locator('.warning-note').textContent(),/1 recorded call.*masked tool names.*excluded/);
 await nav('Config review').click();
 await page.locator('#config-json').fill(JSON.stringify({mcpServers:{fixture:{tools:[{name:marker,scope:url},{name:visibleName}]}}}));
 await page.getByRole('button',{name:'Run static review'}).click();await page.getByRole('heading',{name:'Review results'}).waitFor();
 const results=page.locator('.config-results');assert.match(await results.textContent(),/Masked tool names cannot establish identity.*1 observed definition/);
 assert.match(await results.getByText('Matching names',{exact:true}).locator('..').textContent(),/1\s*\/\s*1/);
 assert.doesNotMatch(await results.textContent(),/SYNTHETIC_QUERY_CANARY/);
}));
