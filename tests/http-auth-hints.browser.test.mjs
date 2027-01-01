import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
test('HTTP declaration metadata distinguishes absent and zero counts, with no claim of verified authorization',{timeout:60000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage(),blocked=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():(blocked.push(r.request().url()),r.abort()));
  page.setDefaultTimeout(8000);await page.goto(base);
  const editor=page.locator('#config-json');
  const metadata=page.getByLabel('HTTP authentication declaration metadata');
  const fixture=JSON.stringify({mcpServers:{fixture:{command:'fictional',tools:['read_file','search']}}});
  const run=async()=>{
   await editor.fill(fixture);
   await page.getByRole('button',{name:'Run static review'}).click();
   await page.getByRole('heading',{name:'Review results'}).waitFor();
   await metadata.waitFor();
  };
  // Older/no-HTTP real worker reports have no HTTP metadata; absence is not a zero-count claim.
  await run();
  assert.match(await metadata.textContent(),/metadata was not recorded.*does not establish that authentication is absent/);
  assert.doesNotMatch(await metadata.textContent(),/0 HTTP\(S\) servers/);
  assert.match(await page.locator('.config-results').textContent(),/Portable tool selection: 0 wildcard servers; 1 named-filter servers/);
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const firstReport=JSON.parse(await page.locator('.config-preview').textContent());
  assert.ok(!Object.hasOwn(firstReport.coverage,'httpAuthHints'));
  await page.getByRole('button',{name:'Pin as baseline'}).click();
  await page.getByRole('heading',{name:'Configuration drift since baseline'}).waitFor();

  // Stub only the new optional coverage contract; no HTTP endpoint or OAuth provider is contacted.
  let hints={httpServers:2,headerServers:0,headerEntries:0,oauthHintServers:0,oidcRequestedServers:0};
  const intercept=async()=>page.route('**/api/config-review',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({...firstReport,coverage:{...firstReport.coverage,httpAuthHints:hints}})}),{times:1});
  await intercept();await run();
  let message=await metadata.textContent();
  assert.match(message,/2 HTTP\(S\) servers; 0 servers with headers \(0 entries\); 0 servers with OAuth hints; 0 servers with OIDC requested/);
  assert.match(message,/Headers may be unrelated to authentication/);
  assert.match(message,/declarations only; actual authentication, credential values and grants were not verified/);
  assert.ok(await page.getByRole('heading',{name:'Configuration drift since baseline'}).isVisible());

  hints={httpServers:3,headerServers:2,headerEntries:4,oauthHintServers:1,oidcRequestedServers:1};
  await intercept();await run();
  message=await metadata.textContent();
  assert.match(message,/3 HTTP\(S\) servers; 2 servers with headers \(4 entries\); 1 server with OAuth hints; 1 server with OIDC requested/);
  await page.getByRole('button',{name:'Preview redacted report'}).click();
  const countExport=JSON.parse(await page.locator('.config-preview').textContent());
  assert.deepEqual(countExport.coverage.httpAuthHints,hints);
  assert.deepEqual(countExport.credentialRefs,firstReport.credentialRefs);
  assert.equal(countExport.score,firstReport.score);

  // Malformed response metadata must not display arbitrary names or fabricate numeric evidence.
  hints={httpServers:3,headerServers:'SYNTHETIC_RAW_HEADER_NAME',headerEntries:4,oauthHintServers:1,oidcRequestedServers:1};
  await intercept();await run();
  message=await metadata.textContent();
  assert.match(message,/metadata was invalid or unavailable.*No counts can be established/);
  assert.ok(!message.includes('SYNTHETIC_RAW_HEADER_NAME'));

  await page.setViewportSize({width:360,height:844});
  hints={httpServers:1,headerServers:1,headerEntries:3,oauthHintServers:1,oidcRequestedServers:0};
  await intercept();await run();
  assert.ok(await metadata.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
});
