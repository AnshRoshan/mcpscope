import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdtemp,writeFile,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';

function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));
 if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium-family browser.');
 return path;
}
function run(...args){return spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8'});}
test('CLI report remains readable on narrow screens, labels findings, and escapes untrusted text',{timeout:60000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-html-report-'));
 let browser;
 try{
  const config=join(tmp,'config.json'),report=join(tmp,'review.html'),artifact=join(tmp,'review.json'),regenerated=join(tmp,'regenerated.html');
  const markup='<img src="https://fixture.invalid/never-contact" onerror="globalThis.BAD=true">';
  const tools=[...Array.from({length:23},(_,i)=>({name:'read_email_'+(i===0?markup:'')+'X'.repeat(65)+i,scope:'fictional'})),...Array.from({length:23},(_,i)=>({name:'send_message_'+'Y'.repeat(120)+i,scope:'fictional'}))];
  await writeFile(config,JSON.stringify({mcpServers:{['Workspace'+ 'Z'.repeat(150)]:{tools}}}));
  const result=run('scan',config,'--out',report,'--artifact',artifact);
  assert.equal(result.status,0,result.stderr);
  const value=JSON.parse(await readFile(artifact,'utf8'));
  assert.ok(value.coverage.truncated,'fixture must exceed finding limit');
  assert.ok(value.triples.some(t=>t.resource.includes(markup)));
  assert.equal(run('report',artifact,regenerated).status,0);
  assert.equal(await readFile(report,'utf8'),await readFile(regenerated,'utf8'));
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [1280,360]){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:width===360,serviceWorkers:'block'});
   const page=await context.newPage();const blocked=[];
   await context.route('**/*',r=>{if(r.request().url()===pathToFileURL(report).href)return r.continue();blocked.push(r.request().url());return r.abort()});
   await page.goto(pathToFileURL(report).href);
   assert.deepEqual(blocked,[],'report must not try external requests');
   assert.equal(await page.locator('img,script,iframe').count(),0);
   assert.equal(await page.evaluate(()=>globalThis.BAD),undefined);
   assert.ok((await page.locator('body').innerText()).includes(markup),'markup must be displayed as literal text');
   const layout=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,expected:document.documentElement.clientWidth}));
   assert.ok(layout.scroll<=width+1&&layout.width<=width+1,`unexpected layout at ${width}: ${JSON.stringify(layout)}`);
   assert.match(await page.locator('meta[name="viewport"]').getAttribute('content'),/width=device-width/);
   assert.equal(await page.getByRole('main').count(),1);
   assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   assert.ok(await page.getByRole('heading',{level:2,name:'Rule findings'}).isVisible());
   assert.equal(await page.getByRole('heading',{level:3}).count(),value.findings.length);
   assert.ok((await page.locator('body').innerText()).includes('Coverage was truncated'));
   assert.match(await page.locator('body').innerText(),/not a probability of harm/);
   assert.equal(await page.locator('article').count(),value.findings.length);
   const summary=page.locator('summary');
   await summary.focus();await page.keyboard.press('Enter');
   assert.ok(await page.locator('details').evaluate(el=>el.open),'keyboard reveals exact score calculation');
   assert.ok((await page.locator('details').innerText()).includes(value.scoreMath));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.keyboard.press('Enter');
   assert.ok(!(await page.locator('details').evaluate(el=>el.open)));
   for(const selector of ['h1','summary','.warning','article h3','article pre','article small']){
    const ratio=await page.locator(selector).first().evaluate(el=>{
     const rgb=s=>s.match(/[\d.]+/g).map(Number);
     const L=c=>c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
     let bg;
     for(let node=el;node;node=node.parentElement){const c=rgb(getComputedStyle(node).backgroundColor);if(c.length===3||c[3]===1){bg=c;break}}
     const values=[L(rgb(getComputedStyle(el).color)),L(bg)].sort((a,b)=>b-a);
     return (values[0]+.05)/(values[1]+.05);
    });
    assert.ok(ratio>=4.5,selector+' contrast '+ratio.toFixed(2));
   }
   if(process.env.MCPSCOPE_REPORT_QA_SCREENSHOTS==='1')await page.screenshot({path:join(process.cwd(),`qa-report-${width}.png`)});
   await context.close();
  }
 }finally{
  if(browser)await browser.close();
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-html-report-'));
  await rm(target,{recursive:true,force:true});
 }
});
