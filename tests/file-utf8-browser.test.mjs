import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdtemp,writeFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
const invalid=(prefix,suffix)=>Buffer.concat([Buffer.from(prefix),Buffer.from([0xc3,0x28]),Buffer.from(suffix)]);
const bom=s=>Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(s)]);
test('file imports reject malformed UTF-8 like the CLI, keep existing drafts, and discard stale invalid reads',{timeout:60000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-utf8-'));
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  const badConfig=invalid('{"mcpServers":{"workspace','":{"tools":[{"name":"read_file"}]}}}');
  const badCapture=invalid('{"tools":[{"name":"read_','","inputSchema":{"type":"object"}}]}');
  // These are valid JSON after replacement decoding, but not valid UTF-8.
  assert.doesNotThrow(()=>JSON.parse(badConfig.toString('utf8')));
  assert.doesNotThrow(()=>JSON.parse(badCapture.toString('utf8')));
  const cliPath=join(tmp,'bad-config.json');await writeFile(cliPath,badConfig);
  const cli=spawnSync(process.execPath,['tools/blastmap.mjs','scan',cliPath],{encoding:'utf8'});
  assert.equal(cli.status,1,'CLI must refuse invalid UTF-8');
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  const posts=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url());});
  page.setDefaultTimeout(8000);
  await page.goto(base);
  const editor=page.locator('#config-json'),configFile=page.getByLabel('Choose configuration JSON');
  const oldConfig=JSON.stringify({mcpServers:{retained:{tools:[{name:'read_file'}]}}});
  await editor.fill(oldConfig);
  await configFile.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:badConfig});
  await page.waitForFunction(v=>document.querySelector('[role="alert"]')||document.querySelector('#config-json').value!==v,oldConfig);
  assert.equal(await editor.inputValue(),oldConfig,'malformed bytes must not overwrite pasted configuration');
  assert.match(await page.getByRole('alert').textContent(),/valid UTF-8/);
  assert.equal(posts.length,0);

  // A legitimately encoded U+FFFD and UTF-8 BOM are valid input, not a decode failure.
  const validConfig=JSON.stringify({mcpServers:{'लोकल�':{tools:[{name:'read_file'}]}}});
  await configFile.setInputFiles({name:'valid.json',mimeType:'application/json',buffer:bom(validConfig)});
  await page.waitForFunction(v=>document.querySelector('#config-json').value===v,validConfig);
  assert.equal(await page.getByRole('alert').count(),0);

  // Control completion of a file read that becomes stale while editing.
  await page.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=async function(){const bytes=await original.call(this);if(this.name.startsWith('slow-'))await new Promise(resolve=>{globalThis.releaseSlowFile=resolve});return bytes;};});
  await configFile.setInputFiles({name:'slow-bad.json',mimeType:'application/json',buffer:badConfig});
  await page.waitForFunction(()=>typeof globalThis.releaseSlowFile==='function');
  await editor.fill(oldConfig);
  await page.evaluate(()=>{globalThis.releaseSlowFile();delete globalThis.releaseSlowFile});
  await page.waitForTimeout(100);
  assert.equal(await editor.inputValue(),oldConfig);
  assert.equal(await page.getByRole('alert').count(),0,'stale invalid bytes must not show a new error');

  await page.locator('.top-actions button').click();
  const drawer=page.getByRole('dialog',{name:'Import capture'});
  const captureText=drawer.locator('#capture-text'),captureName=drawer.locator('#capture-name'),captureFile=drawer.locator('#capture-file');
  const oldCapture=JSON.stringify({tools:[{name:'read_existing',inputSchema:{type:'object'}}]});
  await captureName.fill('Keep this name');
  await captureText.fill(oldCapture);
  await captureFile.setInputFiles({name:'bad.jsonl',mimeType:'application/json',buffer:badCapture});
  await page.waitForFunction(v=>document.querySelector('.import-modal [role="alert"]')||document.querySelector('#capture-text').value!==v,oldCapture);
  assert.equal(await captureText.inputValue(),oldCapture,'malformed bytes must not overwrite pasted capture');
  assert.equal(await captureName.inputValue(),'Keep this name');
  assert.match(await drawer.getByRole('alert').textContent(),/valid UTF-8/);
  assert.equal(posts.length,0);

  const validCapture=JSON.stringify({tools:[{name:'read_लोकल�',inputSchema:{type:'object'}}]});
  await captureFile.setInputFiles({name:'valid.jsonl',mimeType:'application/json',buffer:bom(validCapture)});
  await page.waitForFunction(v=>document.querySelector('#capture-text').value===v,validCapture);
  assert.equal(await drawer.getByRole('alert').count(),0);
  await captureFile.setInputFiles({name:'slow-bad.jsonl',mimeType:'application/json',buffer:badCapture});
  await page.waitForFunction(()=>typeof globalThis.releaseSlowFile==='function');
  await captureText.fill(oldCapture);
  await page.evaluate(()=>{globalThis.releaseSlowFile();delete globalThis.releaseSlowFile});
  await page.waitForTimeout(100);
  assert.equal(await captureText.inputValue(),oldCapture);
  assert.equal(await drawer.getByRole('alert').count(),0);
  assert.equal(await captureName.inputValue(),'Keep this name');
  await drawer.getByRole('button',{name:'Import capture',exact:true}).click();
  await drawer.waitFor({state:'hidden'});
  assert.equal(posts.length,1,'only explicitly submitted retained draft may be sent');
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-utf8-'));
  await rm(target,{recursive:true,force:true});
 }
});
