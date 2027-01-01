import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){const c=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'];const p=c.find(x=>x&&existsSync(x));if(!p)throw Error('Set CHROME_PATH to locally installed Chromium.');return p;}
const req=id=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'PRIVATE_FIXTURE_TOOL',arguments:{note:'PRIVATE_FIXTURE_ARG'}}});
const res=id=>({jsonrpc:'2.0',id,result:{}});
const err=id=>({jsonrpc:'2.0',id,error:{code:-32603,message:'PRIVATE_FIXTURE_ERROR'}});
const toolError=id=>({jsonrpc:'2.0',id,result:{isError:true}});
const ts=ms=>new Date(Date.UTC(2027,0,1)+ms).toISOString();
const w=(message,timestamp)=>({message,timestamp});
const rows=[w(req(1),ts(0)),w(req(2),ts(20)),w(req(3),ts(50)),w(req(4),ts(100)),w(req(5),ts(30)),w(req(6),ts(15)),
 w(res(1),ts(100)),w(err(2),ts(50)),w(res(3),ts(60)),w(toolError(4),ts(200)),w(res(5),ts(30)),
 w(req(7),'2027-01-01T00:00:00'),w(res(7),'2027-01-01T00:00:00.070')];
for(let i=0;i<13;i++){rows.push(w(req(8+i),ts(300+i*10)),w(res(8+i),ts(305+i*10)));}
rows.push(w({jsonrpc:'2.0',method:'notifications/fixture'},ts(999)));
const generic=rows.map(x=>JSON.stringify(x)).join('\n');
const r=(server,dir,time,rpc)=>({...rpc,_meta:{server,dir,ts:ts(time)}});
const recording=[
 r('PRIVATE_FIXTURE_SERVER_A','send',0,req(1)),r('PRIVATE_FIXTURE_SERVER_A','send',10,req(2)),
 r('PRIVATE_FIXTURE_SERVER_B','send',5,req(1)),r('PRIVATE_FIXTURE_SERVER_A','recv',8,req(1)),r('PRIVATE_FIXTURE_SERVER_A','send',15,res(1)),
 r('PRIVATE_FIXTURE_SERVER_A','recv',30,res(1)),r('PRIVATE_FIXTURE_SERVER_A','recv',40,res(2)),r('PRIVATE_FIXTURE_SERVER_B','recv',60,res(1))
].map(x=>JSON.stringify(x)).join('\n');
test('actual relative timing view isolates scope, counts strict supplied overlap and unavailable frames, pagination and keyboard focus at desktop/mobile',{timeout:90000},async()=>{
 const s=await start(0),base='http://127.0.0.1:'+s.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,320]){
   const ctx=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'}),p=await ctx.newPage(),blocked=[],errors=[],posts=[];
   await ctx.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(base+'/')){blocked.push(u);return r.abort();}if(r.request().method()==='POST')posts.push(new URL(u).pathname);return r.continue();});p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused to (connect|apply|execute)/i.test(m.text()))errors.push(m.text());});await p.goto(base);
   const importCapture=async(name,format,text)=>{await p.locator('.top-actions button').click();const d=p.getByRole('dialog',{name:'Import capture'});await d.locator('#capture-name').fill(name);await d.locator('#capture-format').selectOption(format);await d.locator('#capture-text').fill(text);await d.getByRole('button',{name:'Import capture',exact:true}).click();await d.waitFor({state:'hidden'});};
   const panel=p.locator('.relative-timeline'),summary=panel.locator('summary');
   const open=async()=>{if(!(await panel.evaluate(e=>e.open))){await summary.focus();await p.keyboard.press('Enter');}assert.equal(await panel.evaluate(e=>e.open),true);};
   const rowFor=n=>panel.locator('.relative-timeline__row').filter({has:p.getByRole('button',{name:'Inspect frame '+String(n).padStart(3,'0'),exact:true})});
   const facts=async n=>rowFor(n).locator('dd').allTextContents();
   await importCapture('Fictional interval recording','generic',generic);await panel.waitFor();await open();
   assert.match(await panel.getByText(/Eligible request intervals:/).innerText(),/18 \/ 20 visible requests; 2 unavailable, 1 notifications excluded/);
   assert.match(await panel.locator('.relative-timeline__axis').innerText(),/0 to 425 ms/);
   assert.deepEqual(await facts(1),['0 ms','100 ms','100 ms','2']);assert.deepEqual(await facts(2),['20 ms','50 ms','30 ms','1']);assert.deepEqual(await facts(3),['50 ms','60 ms','10 ms','1']);assert.deepEqual(await facts(4),['100 ms','200 ms','100 ms','0']);assert.deepEqual(await facts(5),['30 ms','30 ms','0 ms','0']);
   assert.equal(await rowFor(5).locator('svg line.relative-timeline__point').count(),1);assert.ok(await panel.locator('svg').evaluateAll(els=>els.every(el=>el.getAttribute('aria-hidden')==='true')));
   const opener=rowFor(3).getByRole('button');await opener.focus();await p.keyboard.press('Enter');const drawer=p.getByRole('dialog',{name:'Frame details'});await drawer.waitFor();assert.match(await drawer.innerText(),/FRAME 003/);await p.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});assert.ok(await opener.evaluate(el=>el===document.activeElement));
   const next=panel.getByRole('button',{name:'Next timing page'});await next.focus();await p.keyboard.press('Enter');
   assert.match(await panel.getByText(/Requests 13–20 of 20/).innerText(),/13–20/);assert.match(await rowFor(6).innerText(),/Timing unavailable; no interval or overlap count asserted/);assert.match(await rowFor(7).innerText(),/Timing unavailable/);assert.equal(await rowFor(7).locator('svg').count(),0);
   await p.getByLabel('Filter traffic').fill('status:error');assert.match(await panel.getByText(/Eligible request intervals:/).innerText(),/2 \/ 2 visible requests; 0 unavailable/);assert.deepEqual(await facts(2),['0 ms','30 ms','30 ms','0']);assert.deepEqual(await facts(4),['80 ms','180 ms','100 ms','0']);
   assert.doesNotMatch(await panel.innerText(),/PRIVATE_FIXTURE_|2027-01-01|05:30/);assert.match(await panel.innerText(),/No true simultaneous execution, shared session continuity, time-window rate/);
   const box=await panel.evaluate(e=>({w:e.clientWidth,sw:e.scrollWidth}));assert.ok(box.sw<=box.w+1);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await p.getByRole('button',{name:'Preview export'}).click();const preview=p.getByRole('dialog',{name:'Preview redacted export'});
   await preview.waitFor();const artifact=JSON.parse(await preview.locator('.export-preview').textContent());
   assert.equal(artifact.frames.length,21);assert.equal(artifact.frames.filter(f=>f.relativeTimingObserved===true).length,18);assert.ok(artifact.frames.every(f=>!Object.hasOwn(f,'responseTimestamp')&&!Object.hasOwn(f,'endTimestamp')));
   assert.equal(artifact.frameCoverage,'all-retained');await preview.getByRole('button',{name:'Close export'}).click();await preview.waitFor({state:'hidden'});
   await importCapture('Fictional independent scopes','mcporter',recording);await panel.waitFor();await open();assert.match(await panel.getByText(/Eligible request intervals:/).innerText(),/2 \/ 2 visible requests/);assert.deepEqual(await facts(1),['0 ms','30 ms','30 ms','1']);assert.deepEqual(await facts(2),['10 ms','40 ms','30 ms','1']);
   const menu=p.getByRole('button',{name:'Open navigation'});
   const capture=async label=>{if(width===320){await menu.focus();await p.keyboard.press('Enter');}await p.locator('.capture-list .capture-item').filter({hasText:label}).click();await open();};
   await capture('Fictional independent scopes / server-2 / send');assert.match(await panel.getByText(/Eligible request intervals:/).innerText(),/1 \/ 1 visible requests/);assert.deepEqual(await facts(1),['0 ms','55 ms','55 ms','0']);
   await capture('Fictional independent scopes / server-1 / recv');assert.match(await panel.getByText(/Eligible request intervals:/).innerText(),/1 \/ 1 visible requests/);assert.deepEqual(await facts(1),['0 ms','7 ms','7 ms','0']);assert.doesNotMatch(await panel.innerText(),/PRIVATE_FIXTURE_SERVER_/);
   assert.deepEqual(posts,['/api/capture','/api/capture']);assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);await ctx.close();
  }
 }finally{if(browser)await browser.close();s.closeAllConnections();await new Promise(r=>s.close(r));}
});
