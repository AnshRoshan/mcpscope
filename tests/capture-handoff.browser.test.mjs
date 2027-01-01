import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {renderCaptureHandoff,captureHandoffFilename} from '../src/lib/capture-handoff.ts';
function browserPath(){
 const options=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=options.find(p=>p&&existsSync(p));if(!path)throw Error('Set CHROME_PATH to a local Chromium-family browser.');
 return path;
}
test('count-only handoff renders directly as a portable HTML file and printable brief without active or identifying content',{timeout:60000},async()=>{
 const marker='<img src="https://fixture.invalid/PRIVATE_NAME" onerror="globalThis.BAD=true">';
 const source={name:marker,createdAt:marker,frameCount:5,tools:[marker,marker],surfaceObserved:true,surfaceCoverage:'pagination-observed',anomalies:[marker],inspection:{violations:[marker],findings:[marker]},resultIssues:[marker]};
 const rows=[
  {ordinal:0,rpcId:marker,toolName:marker,timestamp:marker,request:marker,response:marker,method:'tools/call',status:'ok',durationMs:123456.789},
  {ordinal:1,rpcId:marker,toolName:marker,timestamp:marker,request:marker,response:null,method:'tools/call',status:'pending',durationMs:null},
  {ordinal:3,rpcId:marker,toolName:marker,timestamp:marker,request:marker,response:null,method:marker,status:'notification',durationMs:null}
 ];
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-handoff-')),file=join(tmp,captureHandoffFilename);
 let browser;try{
  const report=renderCaptureHandoff(source,rows);assert.ok(!report.includes('PRIVATE_NAME')&&!report.includes('123456.789')&&!report.includes('fixture.invalid'));
  await writeFile(file,report,'utf8');
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [360,1280]){
   const context=await browser.newContext({viewport:{width,height:850},isMobile:width===360,serviceWorkers:'block'}),attempts=[];
   await context.route('**/*',route=>{if(route.request().url()===pathToFileURL(file).href)return route.continue();attempts.push(route.request().url());return route.abort()});
   const page=await context.newPage();
   await page.goto(pathToFileURL(file).href);
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   assert.equal(await page.getByRole('main').count(),1);
   assert.equal(await page.getByRole('region').count(),5);
   assert.match(await page.locator('#coverage + p').textContent(),/Partial retained rows.*3 of 5/);
   assert.equal(await page.locator('img,script,iframe,link,form').count(),0);
   assert.equal(await page.evaluate(()=>globalThis.BAD),undefined);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no document overflow');
   assert.ok(!(await page.locator('body').textContent()).includes('PRIVATE_NAME'));
   assert.match(await page.locator('footer').textContent(),/Even aggregate operational counts may be confidential/);
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   assert.equal(await page.locator('section').first().evaluate(el=>getComputedStyle(el).breakInside),'avoid');
   assert.ok(await page.locator('#coverage').isVisible());assert.ok(await page.locator('footer').isVisible());
   if(width===1280){const pdf=await page.pdf({format:'A4',printBackground:false});assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.byteLength>3000);}
   assert.deepEqual(attempts,[]);await context.close();
  }
 }finally{if(browser)await browser.close();if(existsSync(file))await unlink(file);await rmdir(tmp);}
});

test('actual capture import offers an exact count-only preview and downloads the same printable handoff on desktop and mobile',{timeout:60000},async()=>{
 const {start}=await import('../server.mjs');
 const {readFile}=await import('node:fs/promises');
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 const marker='SYNTHETIC_PRIVATE_CAPTURE_HANDOFF_CANARY';
 const markup='<img src="https://fixture.invalid/'+marker+'" onerror="globalThis.BAD=true">';
 const records=[
  {tools:[{name:marker,inputSchema:{type:'object',required:['quantity'],properties:{quantity:{type:'integer'}}},outputSchema:{type:'object'},description:markup}]},
  {timestamp:'2027-01-01T00:00:00.000Z',message:{jsonrpc:'2.0',id:marker,method:'tools/call',params:{name:marker,arguments:{quantity:2,private:markup}}}},
  {timestamp:'2027-01-01T00:00:00.125Z',message:{jsonrpc:'2.0',id:marker,result:{structuredContent:{private:marker}}}},
  {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:marker,arguments:{quantity:'invalid'}}},
  {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:marker+'unknown',arguments:{private:marker}}},
  {jsonrpc:'2.0',method:'notifications/'+marker,params:{private:marker}}
 ];
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  let expectedHtml;
  for(const width of [360,1280]){
   const context=await browser.newContext({viewport:{width,height:850},isMobile:width===360,serviceWorkers:'block',acceptDownloads:true});
   const page=await context.newPage(),blocked=[],errors=[],posts=[];let allowedFile='';
   page.setDefaultTimeout(8000);
   await context.route('**/*',route=>{
    const url=route.request().url();
    if(url===allowedFile||url.startsWith(base+'/')||url==='about:blank'||url.startsWith('blob:')||url.startsWith('data:')){
     if(route.request().method()==='POST')posts.push(url);
     return route.continue();
    }
    blocked.push(url);return route.abort();
   });
   page.on('pageerror',error=>errors.push(error.message));
   page.on('console',msg=>{if(msg.type()==='error'&&/content security policy/i.test(msg.text()))errors.push(msg.text());});
   await page.goto(base);
   assert.equal(await page.getByRole('button',{name:'Preview export'}).count(),0);
   await page.locator('.top-actions button').click();
   const imp=page.getByRole('dialog',{name:'Import capture'});await imp.locator('#capture-file').setInputFiles({name:marker+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(records))});
   await page.waitForFunction(()=>document.querySelector('#capture-text').value.length>0);
   await imp.getByRole('button',{name:'Import capture',exact:true}).click();await imp.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
   assert.ok((await page.locator('body').textContent()).includes(marker),'fictional identity was actually imported');
   await page.getByLabel('Filter traffic').fill('status:not-a-real-status');
   assert.match(await page.locator('.row-count').textContent(),/0 \/ 4 rows/);
   const open=page.getByRole('button',{name:'Preview export'});await open.focus();await page.keyboard.press('Enter');
   const jsonDialog=page.getByRole('dialog',{name:'Preview redacted export'});
   const original=await jsonDialog.getByLabel('Exact redacted JSON').textContent();
   const originalJson=JSON.parse(original);assert.equal(originalJson.frames.length,4);assert.ok(original.includes(marker),'the ordinary JSON remains diagnostically detailed');
   await jsonDialog.getByRole('button',{name:'Preview count-only HTML'}).click();
   const handoff=page.getByRole('dialog',{name:'Preview count-only HTML'});await handoff.waitFor();
   const preview=await handoff.getByLabel('Exact handoff text').textContent();
   assert.match(preview,/4 of 4/);assert.match(preview,/Request rows: 3/);assert.match(preview,/Matched request rows: 1/);assert.match(preview,/Notification rows \(not requests\): 1/);
   assert.match(preview,/Explicit request-input reviews: 3 of 3 retained tool-call request rows/);
   assert.match(preview,/Valid input verdicts: 1/);assert.match(preview,/Invalid input verdicts: 1/);assert.match(preview,/Skipped input reviews: 1/);
   assert.match(preview,/Retained calls without a reported verdict: 0/);
   assert.ok(!Object.hasOwn(originalJson,'inputReviews')&&!Object.hasOwn(originalJson,'schemaEvidence'),'legacy JSON capture format remains unchanged');
   assert.ok(!preview.includes('quantity')&&!preview.includes('schema-unobserved')&&!preview.includes('schema-violation'));
   assert.match(preview,/aggregate operational counts may be confidential/);assert.ok(!preview.includes(marker)&&!preview.includes('fixture.invalid'));
   assert.ok(await handoff.getByRole('button',{name:'Close handoff'}).evaluate(el=>el===document.activeElement));
   assert.ok(await handoff.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.keyboard.press('Escape');await handoff.waitFor({state:'hidden'});
   assert.ok(await open.evaluate(el=>el===document.activeElement),'focus returns to the export opener');
   await open.click();
   assert.equal(await jsonDialog.getByLabel('Exact redacted JSON').textContent(),original);
   const j=page.waitForEvent('download');await jsonDialog.getByRole('button',{name:'Download redacted JSON'}).click();
   assert.deepEqual(JSON.parse(await readFile(await (await j).path(),'utf8')),originalJson);
   await open.click();await jsonDialog.getByRole('button',{name:'Preview count-only HTML'}).click();await handoff.waitFor();
   const downloaded=page.waitForEvent('download');await handoff.getByRole('button',{name:'Download count-only HTML'}).click();
   const file=await downloaded;assert.equal(file.suggestedFilename(),captureHandoffFilename);
   const path=await file.path(),html=await readFile(path,'utf8');assert.ok(!html.includes(marker)&&!html.includes('fixture.invalid')&&!html.includes('2027-01-01'));
   if(expectedHtml)assert.equal(html,expectedHtml);else expectedHtml=html;
   // Playwright's internal download path uses an opaque extensionless name;
   // save the actual bytes under the browser-suggested HTML filename first.
   const savedDir=await mkdtemp(join(tmpdir(),'mcpscope-downloaded-handoff-'));
   const saved=join(savedDir,captureHandoffFilename);
   try{
   await file.saveAs(saved);assert.equal(await readFile(saved,'utf8'),html);
   allowedFile=pathToFileURL(saved).href;
   const printed=await context.newPage();await printed.goto(allowedFile);
   await printed.getByRole('heading',{name:'Capture review brief'}).waitFor();
   const exact=await printed.evaluate(()=>Array.from(document.querySelectorAll('main h1,main h2,main p,main dl>div,main li,main footer')).map(node=>{
    const term=node.querySelector('dt'),value=node.querySelector('dd');return term&&value?term.textContent+': '+value.textContent:(node.textContent||'').trim();
   }).join('\n\n'));
   assert.equal(exact,preview,'actual downloaded HTML has exactly the previewed text');
   assert.ok(await printed.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await printed.emulateMedia({media:'print'});assert.ok(await printed.locator('footer').isVisible());
   if(width===1280){const pdf=await printed.pdf({format:'A4'});assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.byteLength>3000);}
   await printed.close();
   }finally{if(existsSync(saved))await unlink(saved);await rmdir(savedDir);}
   assert.deepEqual(posts,[base+'/api/capture'],'no network mutation for either download');
   assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
   await context.close();
  }
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
