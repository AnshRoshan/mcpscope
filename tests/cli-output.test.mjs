import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm,symlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const run=(args,options={})=>spawnSync(process.execPath,args,{encoding:'utf8',timeout:5000,...options});
const cli='tools/blastmap.mjs';
const fixture={mcpServers:{fictional:{tools:[{name:'read_file'}]}}};
async function scratch(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-output-'));
 try{const config=join(tmp,'config.json');await writeFile(config,JSON.stringify(fixture));await fn(tmp,config);}
 finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-output-'));await rm(target,{recursive:true,force:true});}
}
async function absent(path){await assert.rejects(stat(path),{code:'ENOENT'});}
test('scan preflights both output destinations without leaving partial files on predictable failure',async()=>{
 await scratch(async(tmp,config)=>{
  const output=join(tmp,'fresh.html'),existing=join(tmp,'existing.json'),same=join(tmp,'same');await writeFile(existing,'untouched fixture');
  for(const [html,json] of [[output,existing],[same,same],[same,tmp+'/./same'],[output,join(tmp,'missing','new.json')]]){
   const result=run([cli,'scan',config,'--out',html,'--artifact',json]);assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');assert.equal(JSON.parse(result.stderr).error.code,'SCAN_ERROR');await absent(html);
  }
  assert.equal(await readFile(existing,'utf8'),'untouched fixture');
  const actual=join(tmp,'actual'),alias=join(tmp,'alias');await mkdir(actual);await symlink(actual,alias,process.platform==='win32'?'junction':'dir');
  const actualTarget=join(actual,'one'),aliasTarget=join(alias,'one');
  const aliased=run([cli,'scan',config,'--out',actualTarget,'--artifact',aliasTarget]);assert.equal(aliased.status,1);await absent(actualTarget);
  const goodJson=join(tmp,'good.json');const good=run([cli,'scan',config,'--out',output,'--artifact',goodJson]);assert.equal(good.status,0,good.stderr);assert.match(await readFile(output,'utf8'),/Review priority/);assert.ok(Array.isArray(JSON.parse(await readFile(goodJson,'utf8')).findings));
 });
});
test('exclusive creation handles a deterministic late collision and reports the completed output',async()=>{
 await scratch(async(tmp,config)=>{
  const output=join(tmp,'report.html'),raced=join(tmp,'raced.json'),hook=join(tmp,'synthetic-race.mjs');
  // Inject a single fictional writer just before the second exclusive open. No timing race or real files.
  await writeFile(hook,`import fs from 'node:fs'; const open=fs.openSync; fs.openSync=function(path,flags,...args){if(path===process.env.FIXTURE_LATE_OUTPUT&&flags==='wx'){const fd=open.call(fs,path,'wx');try{fs.writeFileSync(fd,'late fixture');}finally{fs.closeSync(fd);}}return open.call(fs,path,flags,...args);};`);
  const result=run(['--import',pathToFileURL(hook).href,cli,'scan',config,'--out',output,'--artifact',raced],{env:{...process.env,FIXTURE_LATE_OUTPUT:raced}});
  assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');const error=JSON.parse(result.stderr).error;assert.equal(error.code,'PARTIAL_OUTPUT');assert.deepEqual(error.outputs,[{option:'--out',status:'complete'}]);
  assert.match(await readFile(output,'utf8'),/Review priority/);assert.equal(await readFile(raced,'utf8'),'late fixture');
 });
});
