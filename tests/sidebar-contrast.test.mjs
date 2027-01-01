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
async function contrast(locator){
 await locator.waitFor({state:'visible'});
 return locator.evaluate(el=>{
  const rgb=s=>s.match(/[\d.]+/g).map(Number);
  const luminance=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  let background;
  for(let current=el;current;current=current.parentElement){
   const rgba=rgb(getComputedStyle(current).backgroundColor);
   if(rgba.length===3||rgba[3]===1){background=rgba;break}
   if(rgba[3]!==0)throw Error('Unexpected translucent background in contrast fixture');
  }
  if(!background)throw Error('Missing opaque ancestor background');
  const values=[luminance(rgb(getComputedStyle(el).color)),luminance(background)].sort((a,b)=>b-a);
  return (values[0]+.05)/(values[1]+.05);
 });
}
async function check(label,loc){
 const ratio=await contrast(loc);
 assert.ok(ratio>=4.5,`${label} contrast was ${ratio.toFixed(2)}:1`);
}
test('sidebar small labels retain at least 4.5:1 text contrast in empty, active and selected states',{timeout:60000},async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage();
  await context.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  page.setDefaultTimeout(8000);
  for(const width of [1280,360]){
   await page.setViewportSize({width,height:844});
   await page.goto(base);
   if(width===360)await page.getByRole('button',{name:'Open navigation'}).click();
   await check('local review label',page.locator('.side-section-label span'));
   await check('empty capture label',page.locator('.side-empty'));
   await check('sidebar privacy footer',page.locator('.sidebar-foot small'));
   if(width===360)await page.getByRole('button',{name:'Close navigation'}).click();
   await page.locator('.top-actions button').click();
   const modal=page.getByRole('dialog',{name:'Import capture'});
   await modal.getByRole('button',{name:'Load fictional example'}).click();
   await modal.getByRole('button',{name:'Import capture',exact:true}).click();
   await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor();
   if(width===360)await page.getByRole('button',{name:'Open navigation'}).click();
   await check('active traffic badge',page.locator('.nav-item.active kbd'));
   await check('selected capture metadata',page.locator('.capture-item.chosen small'));
   await page.locator('.capture-item.chosen').hover();
   await check('selected capture metadata hovered',page.locator('.capture-item.chosen small'));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await context.close();
 }finally{
  if(browser)await browser.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
});
