import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';
function browserPath(){const c=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium'];const p=c.find(x=>x&&existsSync(x));if(!p)throw Error('Set CHROME_PATH to an installed Chromium browser.');return p;}
const req=(id)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'PRIVATE_FIXTURE_TOOL',arguments:{value:'PRIVATE_FIXTURE_ARG'}}});
const reply=(id,result)=>({jsonrpc:'2.0',id,result});
const rpcError=id=>({jsonrpc:'2.0',id,error:{code:-32603,message:'PRIVATE_FIXTURE_ERROR'}});
const timestamp=(ms)=>new Date(Date.UTC(2027,0,1)+ms).toISOString();
const wrap=(message,ms)=>({message,timestamp:timestamp(ms)});
const generic=[wrap(req(1),0),wrap(reply(1,{}),0),wrap(req(2),100),wrap(rpcError(2),180),req(3),reply(3,{}),wrap(req(4),300)].map(JSON.stringify).join('\n');
const rr=(dir,ts,rpc)=>({...rpc,_meta:{server:'PRIVATE_FIXTURE_SERVER',dir,ts:timestamp(ts)}});
const recording=[rr('send',100,req(1)),rr('recv',120,reply(1,{isError:true})),rr('send',200,req(2)),rr('recv',195,reply(2,{})),rr('send',300,req(3)),rr('recv',5300,rpcError(3)),rr('send',6000,req(4)),rr('recv',6020,reply(4,{})),
 {...rr('send',7000,{jsonrpc:'2.0',id:1,method:'tools/list'}),_meta:{server:'PRIVATE_SURFACE_ONLY_SCOPE',dir:'send',ts:timestamp(7000)}},
 {...rr('recv',7001,reply(1,{tools:[]})),_meta:{server:'PRIVATE_SURFACE_ONLY_SCOPE',dir:'recv',ts:timestamp(7001)}}].map(JSON.stringify).join('\n');

test('actual loopback duration bands preserve matched outcome partitions, zero, missing and exact shared-scale counts on desktop/mobile',{timeout:90000},async()=>{
 const s=await start(0),base='http://127.0.0.1:'+s.address().port;let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,320]){
   const ctx=await browser.newContext({viewport:{width,height:820},serviceWorkers:'block'}),outbound=[],errors=[],posts=[],p=await ctx.newPage();
   await ctx.route('**/*',r=>{const u=r.request().url();if(!u.startsWith(base+'/')){outbound.push(u);return r.abort();}if(r.request().method()==='POST')posts.push(new URL(u).pathname);return r.continue();});p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused to (connect|apply|execute)/i.test(m.text()))errors.push(m.text());});await p.goto(base);
   const importCapture=async(name,format,input)=>{await p.locator('.top-actions button').click();const d=p.getByRole('dialog',{name:'Import capture'});await d.locator('#capture-format').selectOption(format);await d.locator('#capture-name').fill(name);await d.locator('#capture-text').fill(input);await d.getByRole('button',{name:'Import capture',exact:true}).click();await d.waitFor({state:'hidden'});};
   await importCapture('Synthetic A','generic',generic);await importCapture('Synthetic B','mcporter',recording);
   if(width===320){const menu=p.getByRole('button',{name:'Open navigation'});await menu.focus();await p.keyboard.press('Enter');}
   const nav=p.getByRole('navigation',{name:'Main navigation'});await nav.waitFor();const metrics=nav.getByRole('button').filter({has:p.getByText('Metrics',{exact:true})});await metrics.focus();await p.keyboard.press('Enter');
   const region=p.getByRole('region',{name:'Compare recorded tool-call evidence'}),a=region.getByLabel('Capture A'),b=region.getByLabel('Capture B');await region.waitFor();
   await a.selectOption({label:'Capture 1: Synthetic A'});await b.selectOption({label:'Capture 2: Synthetic B / server-1 / send'});
   const panel=region.locator('.duration-dist'),summary=panel.locator('summary'),outcome=panel.getByLabel('Recorded outcome');assert.equal(await panel.evaluate(el=>el.open),false);
   await summary.focus();await p.keyboard.press('Enter');assert.equal(await panel.evaluate(el=>el.open),true);await p.keyboard.press('Tab');assert.ok(await outcome.evaluate(el=>el===document.activeElement));
   const table=panel.getByRole('table'),row=label=>table.getByRole('rowheader',{name:label,exact:true}).locator('..').locator('td'),counts=async(label)=>row(label).allTextContents().then(a=>a.map(t=>t.trim()));
   // Native meters contain identical fallback text for non-meter browsers; visible count text
   // is one span per band, while the unavailable row has no meter.
   const bandCounts=async(label)=>row(label).locator('.duration-dist__count').allTextContents();
   assert.deepEqual(await bandCounts('0 ms'),['1','0']);assert.deepEqual(await bandCounts('10 to below 50 ms'),['0','2']);assert.deepEqual(await bandCounts('50 to below 100 ms'),['1','0']);assert.deepEqual(await bandCounts('5,000 ms and above'),['0','1']);assert.deepEqual(await counts('Unavailable duration (not in bands)'),['1','1']);
   assert.match(await panel.getByRole('status').innerText(),/A: 2 measured of 3 matched; 1 unavailable.*B: 3 measured of 4 matched; 1 unavailable/s);
   const meters=panel.locator('meter');assert.equal(await meters.count(),16);assert.ok(await meters.evaluateAll(els=>els.every(el=>el.getAttribute('aria-hidden')==='true'&&el.max===2&&el.min===0&&el.getBoundingClientRect().width>0)));
   assert.match(await table.locator('caption').innerText(),/Common bar scale: 0 to 2 samples per band/);
   await outcome.selectOption('rpc-error');assert.ok(await outcome.evaluate(el=>el===document.activeElement));assert.match(await panel.getByRole('status').innerText(),/A: 1 measured of 1 matched; 0 unavailable.*B: 1 measured of 1 matched; 0 unavailable/s);assert.deepEqual(await bandCounts('50 to below 100 ms'),['1','0']);assert.deepEqual(await bandCounts('5,000 ms and above'),['0','1']);assert.deepEqual(await bandCounts('0 ms'),['0','0']);
   await outcome.selectOption('tool-error');assert.match(await panel.getByRole('status').innerText(),/A: 0 measured of 0 matched; 0 unavailable.*B: 1 measured of 1 matched; 0 unavailable/s);assert.deepEqual(await bandCounts('10 to below 50 ms'),['0','1']);
   await outcome.selectOption('result');assert.match(await panel.getByRole('status').innerText(),/A: 1 measured of 2 matched; 1 unavailable.*B: 1 measured of 2 matched; 1 unavailable/s);assert.deepEqual(await bandCounts('0 ms'),['1','0']);assert.deepEqual(await counts('Unavailable duration (not in bands)'),['1','1']);
   assert.doesNotMatch(await panel.innerText(),/PRIVATE_FIXTURE_|PRIVATE_SURFACE_ONLY_SCOPE/);
   const geometry=await panel.evaluate(el=>({w:el.clientWidth,sw:el.scrollWidth}));assert.ok(geometry.sw<=geometry.w+1);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await b.selectOption({label:'Capture 3: Synthetic B / server-2 / send'});
   assert.equal(await panel.evaluate(el=>el.open),false);await summary.focus();await p.keyboard.press('Enter');await p.keyboard.press('Tab');assert.ok(await outcome.evaluate(el=>el===document.activeElement));
   await outcome.selectOption('tool-error');assert.match(await table.locator('caption').innerText(),/No observed durations.*Zero band counts do not imply zero latency/);
   assert.match(await panel.getByRole('status').innerText(),/A: 0 measured of 0 matched; 0 unavailable.*B: 0 measured of 0 matched; 0 unavailable/s);
   await region.getByRole('button',{name:'Reset comparison'}).click();assert.equal(await panel.count(),0);assert.deepEqual(posts,['/api/capture','/api/capture']);assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);await ctx.close();
  }
 }finally{if(browser)await browser.close();s.closeAllConnections();await new Promise(r=>s.close(r));}
});
