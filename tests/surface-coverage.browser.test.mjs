import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {start} from '../server.mjs';

function browserPath(){
  const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',process.env['PROGRAMFILES(X86)']&&process.env['PROGRAMFILES(X86)']+'/Microsoft/Edge/Application/msedge.exe','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
  const path=candidates.find(p=>p&&existsSync(p));
  if(!path)throw Error('Set CHROME_PATH to a locally installed browser; no browser download is performed.');
  return path;
}
const tool=name=>({name,inputSchema:{type:'object',properties:{value:{type:'string'}}}});
const cursor='SYNTHETIC_CURSOR_NOT_FOR_METADATA';
const before={tools:[tool('common_fixture'),tool('old_only_fixture')]};
const after=[
  {jsonrpc:'2.0',id:7,result:{tools:[{...tool('common_fixture'),inputSchema:{...tool('common_fixture').inputSchema,required:['value']}},tool('new_only_fixture')],nextCursor:cursor}},
  {jsonrpc:'2.0',id:8,method:'tools/call',params:{name:'common_fixture'}},{jsonrpc:'2.0',id:8,result:{content:[]}},
  {jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'new_only_fixture'}},{jsonrpc:'2.0',id:9,result:{content:[]}},
];

test('pagination marker survives real worker import, filtered export and pinned snapshot diff',{timeout:60000},async()=>{
  const server=await start(0);
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:browserPath(),headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'});
    const blocked=[],errors=[];
    await context.route('**/*',async route=>{
      const url=route.request().url();
      if(url.startsWith(base+'/')||url==='about:blank'||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
      blocked.push(url);return route.abort();
    });
    const page=await context.newPage();page.setDefaultTimeout(8000);
    page.on('pageerror',error=>errors.push(error.message));
    const nav=name=>page.locator('nav .nav-item').filter({has:page.getByText(name,{exact:true})});
    async function importCapture(label,data){
      await page.locator('.top-actions button').click();
      const modal=page.getByRole('dialog',{name:'Import capture'});
      await modal.locator('#capture-name').fill(label);
      await modal.locator('#capture-text').fill(JSON.stringify(data));
      await modal.getByRole('button',{name:'Import capture',exact:true}).click();
      await modal.waitFor({state:'hidden'});
      await page.getByRole('heading',{name:'Traffic',exact:true}).waitFor({state:'visible'});
    }
    async function pin(){
      await nav('Tools').click();
      await page.getByRole('button',{name:'Pin snapshot'}).click();
      await page.getByRole('heading',{name:'Diff',exact:true}).waitFor({state:'visible'});
    }
    await page.goto(base);
    await importCapture('Before fixture',before);
    await pin();
    await importCapture('Paged after fixture',after);
    // Filtering is presentation-only: export retains both recorded requests.
    await page.getByRole('textbox',{name:'Filter traffic'}).fill('tool:common_fixture');
    assert.equal(await page.locator('.traffic-table tbody tr').count(),1);
    await page.getByRole('button',{name:'Preview export'}).click();
    const modal=page.getByRole('dialog',{name:'Preview redacted export'});
    const preview=await modal.locator('.export-preview').textContent();
    const artifact=JSON.parse(preview);
    assert.equal(artifact.partial,false);
    assert.equal(artifact.frameCoverage,'all-retained');
    assert.equal(artifact.capture.frameCount,2);
    assert.equal(artifact.frames.length,2);
    assert.equal(artifact.capture.surfaceCoverage,'pagination-observed');
    assert.ok(!preview.includes(cursor),'standalone cursor value must not become retained metadata');
    assert.match(await modal.textContent(),/traffic filters do not limit export/i);
    const download=page.waitForEvent('download');
    await modal.getByRole('button',{name:'Download redacted JSON'}).click();
    assert.deepEqual(JSON.parse(await readFile(await (await download).path(),'utf8')),artifact);
    await nav('Tools').click();
    assert.match(await page.locator('.content-panel').textContent(),/Pagination observed.*complete tool catalog is not established/i);
    await page.getByRole('button',{name:'Pin snapshot'}).click();
    await page.getByRole('heading',{name:'Diff',exact:true}).waitFor({state:'visible'});
    await page.locator('#diff-a').selectOption({index:1});
    await page.locator('#diff-b').selectOption({index:2});
    assert.match(await page.locator('#diff-b option:checked').textContent(),/possibly incomplete/);
    const diff=page.locator('.diff-results');
    assert.match(await diff.textContent(),/additions and removals cannot be confirmed/);
    const removed=diff.locator('.change-row').filter({hasText:'old_only_fixture'});
    const added=diff.locator('.change-row').filter({hasText:'new_only_fixture'});
    assert.match(await removed.textContent(),/removal unconfirmed/);
    assert.match(await added.textContent(),/addition unconfirmed/);
    assert.equal(await removed.locator('.change-mark.breaking').count(),0);
    assert.equal(await added.locator('.change-mark.breaking').count(),0);
    assert.ok(await diff.locator('.change-row').filter({hasText:'common_fixture'}).filter({hasText:'became required'}).locator('.change-mark.breaking').count()>0);
    assert.doesNotMatch(await diff.textContent(),/Tool removed|Tool added/);
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    await context.close();
  }finally{
    if(browser)await browser.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
