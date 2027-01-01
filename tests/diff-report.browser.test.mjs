import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,realpath,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,relative,isAbsolute,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';
function browserPath(){
 const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 const path=candidates.find(p=>p&&existsSync(p));if(!path)throw Error('Set CHROME_PATH to a locally installed Chromium browser.');
 return path;
}
test('actual portable Node-only scanner artifacts produce one count-only comparison document, readable and printable in Chromium',{timeout:60000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-comparison-'));let browser;
 const out=join(tmp,'portable'),before=join(tmp,'before.json'),after=join(tmp,'after.json'),cfga=join(tmp,'before-config.json'),cfgb=join(tmp,'after-config.json'),html=join(tmp,'comparison.html');
 const marker='FICTIONAL_COMPARISON_BROWSER_IDENTITY';
 const run=(script,...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:20000});
 const cli=join(out,'tools','blastmap.mjs');
 try{
  const packaged=run('scripts/package-standalone.mjs','--out',out);assert.equal(packaged.status,0,packaged.stderr);
  assert.equal(run(join(out,'verify-package.mjs')).status,0);
  assert.equal(existsSync(join(out,'node_modules')),false);
  const beforeConfig={mcpServers:{[marker]:{tools:[{name:'read_email_'+marker,scope:marker},{name:'send_message_'+marker,scope:'*'}]},remote:{url:'https://fixture.invalid/mcp',headers:{Authorization:'Bearer '+marker}}}};
  await writeFile(cfga,JSON.stringify(beforeConfig));await writeFile(cfgb,JSON.stringify({mcpServers:{}}));
  assert.equal(run(cli,'scan',cfga,'--artifact',before).status,0);assert.equal(run(cli,'scan',cfgb,'--artifact',after).status,0);
  const a=JSON.parse(await readFile(before,'utf8'));assert.ok(JSON.stringify(a).includes(marker),'actual artifact retained identifying synthetic labels');
  const r=run(cli,'diff-report',before,after,html);assert.equal(r.status,0,r.stderr);const raw=await readFile(html,'utf8');assert.ok(!raw.includes(marker)&&!raw.includes('fixture.invalid'));for(const f of a.findings)assert.ok(!raw.includes(f.fingerprint));
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const width of [360,1280]){
   const context=await browser.newContext({viewport:{width,height:850},isMobile:width===360,serviceWorkers:'block'}),blocked=[];
   await context.route('**/*',route=>{if(route.request().url()===pathToFileURL(html).href)return route.continue();blocked.push(route.request().url());return route.abort()});
   const page=await context.newPage();await page.goto(pathToFileURL(html).href);
   assert.equal(await page.getByRole('main').count(),1);assert.equal(await page.getByRole('heading',{level:1}).count(),1);
   assert.equal(await page.getByRole('table').count(),3);
   assert.match(await page.getByRole('row',{name:'Findings retained '+a.findings.length+' 0 -'+a.findings.length}).textContent(),/Findings retained/);
   assert.equal(await page.getByRole('row',{name:'Header entries 1 Not reported —'}).count(),1);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.equal(await page.locator('script,img,iframe,link,form').count(),0);
   assert.match(await page.locator('footer').textContent(),/Even counts may reveal confidential/);
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   assert.ok(await page.locator('#coverage').isVisible()&&await page.locator('footer').isVisible());
   if(width===1280){const pdf=await page.pdf({format:'A4'});assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.byteLength>3000);}
   assert.deepEqual(blocked,[]);await context.close();
  }
 }finally{
  if(browser)await browser.close();
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-comparison-'));
  await rm(target,{recursive:true,force:true});
 }
});
