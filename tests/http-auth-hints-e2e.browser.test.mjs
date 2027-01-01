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

test('real browser HTTP auth declarations retain counts only, leave scores unchanged, and never contact configured endpoint',{timeout:60000},async()=>{
 let connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.writeHead(503);res.end('Synthetic endpoint must not be contacted');});
 sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 let server,browser;
 try{
  server=await start(0);
  const base='http://127.0.0.1:'+server.address().port;
  const endpoint='http://127.0.0.1:'+sentinel.address().port+'/fictional-mcp';
  const marker='PRIVATE_SYNTHETIC_HTTP_AUTH_CANARY';
  const plain={mcpServers:{fictional:{type:'http',url:endpoint,tools:['*']}}};
  const configured={mcpServers:{fictional:{...plain.mcpServers.fictional,
   headers:{['X-'+marker+'_NAME']:marker+'_VALUE',Authorization:'Bearer '+marker+'_TOKEN',Accept:'application/json'},
   oauthClientId:marker+'_CLIENT_ID',oauthScopes:[marker+'_SCOPE'],oauthPublicClient:false,oauthGrantType:'client_credentials',oidc:true
  }}};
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
  const editor=page.locator('#config-json'),choose=page.getByLabel('Choose configuration JSON');
  const summary=page.locator('[aria-label="HTTP authentication declaration metadata"]');
  async function review(input,label){
   await choose.setInputFiles({name:label+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(input))});
   await page.waitForFunction(()=>document.querySelector('#config-json').value.length>0);
   const event=page.waitForResponse(res=>res.url()===base+'/api/config-review'&&res.request().method()==='POST');
   await page.getByRole('button',{name:'Run static review'}).click();
   const res=await event;assert.equal(res.status(),200);const report=await res.json();
   await summary.waitFor({state:'visible'});assert.equal(await editor.inputValue(),'');
   return report;
  }
  const before=await review(plain,'plain-fictional');
  assert.deepEqual(before.coverage.httpAuthHints,{httpServers:1,headerServers:0,headerEntries:0,oauthHintServers:0,oidcRequestedServers:0});
  assert.match(await summary.textContent(),/0 servers with headers \(0 entries\)/);
  await page.getByRole('button',{name:'Pin as baseline'}).click();
  const after=await review(configured,'configured-fictional');
  assert.deepEqual(after.coverage.httpAuthHints,{httpServers:1,headerServers:1,headerEntries:3,oauthHintServers:1,oidcRequestedServers:1});
  assert.equal(after.score,before.score);assert.equal(after.scoreMath,before.scoreMath);
  assert.deepEqual(after.findings,before.findings);
  assert.deepEqual(after.triples,before.triples);assert.deepEqual(after.credentialRefs,before.credentialRefs);
  assert.match(await summary.textContent(),/1 HTTP\(S\) server; 1 server with headers \(3 entries\); 1 server with OAuth hints; 1 server with OIDC requested\./);
  assert.match(await summary.textContent(),/Headers may be unrelated to authentication/);
  assert.match(await summary.textContent(),/actual authentication, credential values and grants were not verified/);
  assert.equal(await page.locator('.summary-strip > div').filter({hasText:'REVIEW PRIORITY'}).locator('strong').textContent(),after.score+'/100');
  assert.equal(await page.locator('.setting-row').filter({hasText:'Priority change'}).locator('strong').textContent(),'0');
  assert.ok(!JSON.stringify(after).includes(marker));
  assert.ok(!(await page.content()).includes(marker),'canary omitted from retained DOM after successful scan');
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const preview=await page.locator('#config-export-preview pre').textContent();
  assert.ok(!preview.includes(marker));assert.deepEqual(JSON.parse(preview),after);
  const event=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download reviewed JSON'}).click();
  const download=await event;
  assert.equal(download.suggestedFilename(),'mcpscope-static-review.json');
  assert.equal(await readFile(await download.path(),'utf8'),preview);
  assert.deepEqual(blocked,[],'no attempted remote requests by browser');
  assert.deepEqual(errors,[]);
  assert.equal(connections,0,'configured endpoint received no TCP connections');
  assert.equal(requests,0,'configured endpoint received no HTTP requests');
  await context.close();
 }finally{
  if(browser)await browser.close();
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));
 }
});