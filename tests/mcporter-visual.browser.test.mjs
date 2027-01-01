import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
const ts='2026-05-16T12:00:00.000Z',end='2026-05-16T12:00:00.100Z';
const row=(server,dir,rpc,when=ts)=>({...rpc,_meta:{server,dir,ts:when}});
const list=id=>({jsonrpc:'2.0',id,method:'tools/list'});
const result=(id,body)=>({jsonrpc:'2.0',id,result:body});
const call=id=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture',arguments:{authorization:'Bearer SYNTHETIC_AUTH_TOKEN_123'}}});
const tool=type=>({name:'fixture',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type}},required:['value']}});
const a='SYNTHETIC_RAW_SERVER_A',b='SYNTHETIC_RAW_SERVER_B';
const text=[row(a,'lifecycle',{method:'$transport/start'}),row(a,'send',list(1)),row(b,'send',list(1)),row(a,'recv',list(1)),row(a,'recv',result(1,{tools:[tool('integer')]}),end),row(b,'recv',result(1,{tools:[tool('string')]}),end),row(a,'send',result(1,{tools:[]}),end),row(a,'send',call(2)),row(b,'send',call(2)),row(a,'recv',result(2,{structuredContent:{value:1}}),end),row(b,'recv',result(2,{structuredContent:{value:'ok'}}),end),row(a,'send',list(3)),row(a,'lifecycle',{method:'$transport/close'}),row(a,'recv',result(3,{tools:[]}),end)].map(JSON.stringify).join('\n');
async function fits(locator,label){
 const box=await locator.evaluate(el=>({width:el.clientWidth,height:el.clientHeight,scrollWidth:el.scrollWidth,scrollHeight:el.scrollHeight}));
 assert.ok(box.scrollWidth<=box.width+1&&box.scrollHeight<=box.height+1,label+' clipped: '+JSON.stringify(box));
}
test('actual MCPorter long scoped labels, import selector and export are usable at desktop/mobile widths',{timeout:60000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
  const page=await context.newPage(),errors=[],outbound=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(base+'/')||url.startsWith('blob:'))return r.continue();outbound.push(url);return r.abort()});
  page.setDefaultTimeout(8000);
  for(const width of [360,1280]){
   await page.setViewportSize({width,height:844});await page.goto(base);
   await page.locator('.top-actions button').click();
   const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.locator('#capture-format').selectOption('mcporter');
   await modal.locator('#capture-name').fill('Fictional integration recording / extended scope identification / 2027-01-01');
   await modal.locator('#capture-text').fill(text);
   const fields=await modal.evaluate(el=>{
    const select=el.querySelector('#capture-format').getBoundingClientRect(),label=el.querySelector('label[for="capture-name"]').getBoundingClientRect(),name=el.querySelector('#capture-name').getBoundingClientRect();
    return {gap:label.top-select.bottom,selector:select.width,name:name.width};
   });
   assert.ok(fields.gap>=12,'import format must be spaced from name label');
   assert.ok(Math.abs(fields.selector-fields.name)<=2,'format selector aligns with name field');
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();await modal.waitFor({state:'hidden'});
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
   await fits(page.locator('.context-badge'),'selected capture name');
   await fits(page.getByLabel('Capture provenance'),'forward scope provenance');
   if(width===360){await page.getByRole('button',{name:'Open navigation'}).focus();await page.keyboard.press('Enter');}
   const captures=page.locator('.capture-item');
   assert.equal(await captures.count(),3,'actual adapter/worker returns three scopes');
   for(const label of await captures.locator('strong').all())await fits(label,'sidebar capture name');
   for(const meta of await captures.locator('small').all())await fits(meta,'sidebar scope metadata');
   const reverse=captures.filter({hasText:'server-1 / recv'});
   await reverse.focus();await page.keyboard.press('Enter');
   await fits(page.locator('.context-badge'),'reverse capture name');
   const provenance=page.getByLabel('Capture provenance');
   assert.match(await provenance.textContent(),/server-1.*initiator recv.*session continuity unknown/);
   await fits(provenance,'reverse scope provenance');
   await page.getByRole('button',{name:'Preview export'}).click();
   const exportModal=page.getByRole('dialog',{name:'Preview redacted export'}),preview=exportModal.locator('.export-preview');
   const exported=JSON.parse(await preview.textContent());
   assert.equal(exported.capture.provenance.initiator,'recv');
   assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight>el.clientHeight),'export should scroll vertically but not horizontally');
   await preview.focus();await page.keyboard.press('PageDown');await page.waitForFunction(()=>document.querySelector('.export-preview').scrollTop>0);
   const downloadEvent=page.waitForEvent('download');await exportModal.getByRole('button',{name:'Download redacted JSON'}).click();
   const download=await downloadEvent;assert.deepEqual(JSON.parse(await readFile(await download.path(),'utf8')),exported);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page should not overflow');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
  await context.close();
 }finally{
  if(browser)await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 }
});
