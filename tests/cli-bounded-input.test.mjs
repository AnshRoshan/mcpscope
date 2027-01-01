import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const cli='tools/blastmap.mjs',limit=200000;
const run=(args,options={})=>spawnSync(process.execPath,args,{encoding:'utf8',timeout:5000,...options});
async function scratch(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-input-'));
 try{await fn(tmp);}finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-input-'));await rm(target,{recursive:true,force:true});}
}
function boundary(){const json='{"mcpServers":{}}';return json+' '.repeat(limit-Buffer.byteLength(json));}
function denied(result){assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');assert.equal(JSON.parse(result.stderr).error.code,'SCAN_ERROR');}
test('scan accepts the exact byte boundary and rejects oversized, non-regular and invalid UTF-8 inputs',async()=>{
 await scratch(async tmp=>{
  const path=join(tmp,'config.json'),artifact=join(tmp,'result.json');
  await writeFile(path,boundary());assert.equal((await stat(path)).size,limit);
  const ok=run([cli,'scan',path,'--artifact',artifact]);assert.equal(ok.status,0,ok.stderr);assert.equal(JSON.parse(await readFile(artifact,'utf8')).score,0);
  const rejected=join(tmp,'rejected.json');
  await writeFile(path,boundary()+' ');denied(run([cli,'scan',path,'--artifact',rejected]));
  denied(run([cli,'scan',tmp,'--artifact',rejected]));
  await writeFile(path,Buffer.concat([Buffer.from('{"mcpServers":{},"note":"'),Buffer.from([0xc3]),Buffer.from('"}')]));denied(run([cli,'scan',path,'--artifact',rejected]));
  await assert.rejects(stat(rejected),{code:'ENOENT'});
 });
});
test('scan bounds actual read after a deterministic one-byte growth and closes its descriptor',async()=>{
 await scratch(async tmp=>{
  const input=join(tmp,'config.json'),hook=join(tmp,'growth.mjs'),evidence=join(tmp,'evidence.json'),output=join(tmp,'report.json');await writeFile(input,boundary());
  await writeFile(hook,`import fs from 'node:fs'; const open=fs.openSync, fstat=fs.fstatSync, read=fs.readSync, readFile=fs.readFileSync, close=fs.closeSync; let fd,grew=false,closed=false,total=0,maxRequest=0,unbounded=false;
fs.openSync=function(path,...args){const result=open.call(fs,path,...args);if(path===process.env.FIXTURE_INPUT&&typeof args[0]==='number')fd=result;return result;};
fs.fstatSync=function(id,...args){const result=fstat.call(fs,id,...args);if(id===fd&&!grew){grew=true;fs.appendFileSync(process.env.FIXTURE_INPUT,' ');}return result;};
fs.readSync=function(id,buffer,offset,length,...args){const n=read.call(fs,id,buffer,offset,length,...args);if(id===fd){total+=n;maxRequest=Math.max(maxRequest,length);}return n;};
fs.readFileSync=function(path,...args){if(path===process.env.FIXTURE_INPUT){unbounded=true;fs.appendFileSync(path,' ');}return readFile.call(fs,path,...args);};
fs.closeSync=function(id){const result=close.call(fs,id);if(id===fd)closed=true;return result;};
process.on('exit',()=>fs.writeFileSync(process.env.FIXTURE_EVIDENCE,JSON.stringify({grew,closed,total,maxRequest,unbounded})));`);
  const result=run(['--import',pathToFileURL(hook).href,cli,'scan',input,'--artifact',output],{env:{...process.env,FIXTURE_INPUT:input,FIXTURE_EVIDENCE:evidence}});
  denied(result);assert.equal((await stat(input)).size,limit+1);
  assert.deepEqual(JSON.parse(await readFile(evidence,'utf8')),{grew:true,closed:true,total:limit+1,maxRequest:limit+1,unbounded:false});await assert.rejects(stat(output),{code:'ENOENT'});
 });
});
