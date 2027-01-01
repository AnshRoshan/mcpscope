import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,copyFile,writeFile,readdir,realpath,rm} from 'node:fs/promises';
import {join,dirname,relative,isAbsolute,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {VERSION} from '../tools/engine.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const cli=join(root,'tools','blastmap.mjs');
const run=(script,cwd,...args)=>spawnSync(process.execPath,[script,...args],{cwd,encoding:'utf8'});
async function isolated(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-help-test-'));
 try{await fn(tmp);}
 finally{
  const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-help-test-'));
  await rm(target,{recursive:true,force:true});
 }
}
test('no arguments and top-level help are successful, informative, and side-effect free',async()=>isolated(async cwd=>{
 for(const args of [[],['--help'],['-h'],['help']]){
  const result=run(cli,cwd,...args);
  assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
  for(const evidence of ['Usage:','scan <config.json>','diff <before.json> <after.json>','report <artifact.json> <output.html>','--fail-on','Node.js 24+','200,000 UTF-8 bytes','1,000 declarations','500 distinct findings','1 MiB','Exit codes:','inconclusive','Masking is incomplete','not executed','node server.mjs','127.0.0.1:4317','not a signature']){
   assert.ok(result.stdout.includes(evidence),evidence);
  }
 }
 assert.deepEqual(await readdir(cwd),[]);
}));
test('focused help works for commands without reading input or writing reports',async()=>isolated(async cwd=>{
 for(const operation of ['scan','diff','report']){
  for(const args of [[operation,'--help'],[operation,'-h'],['help',operation]]){
   const result=run(cli,cwd,...args);
   assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
   assert.match(result.stdout,new RegExp('Usage: node tools/blastmap\\.mjs '+operation+' '));
  }
 }
 assert.deepEqual(await readdir(cwd),[]);
}));
test('source and portable copies identify package and scanner rules versions independently',async()=>isolated(async cwd=>{
 const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 for(const flag of ['--version','-V','-v','version']){
  const x=run(cli,cwd,flag);assert.equal(x.status,0,x.stderr);assert.equal(x.stderr,'');
  assert.equal(x.stdout.trim(),`MCPscope package ${manifest.version} (scanner rules ${VERSION})`);
 }
 // Copy the Node-only CLI files as the standalone packager does; no dependencies or package.json.
 const portable=join(cwd,'portable');
 for(const file of ['tools/blastmap.mjs','tools/engine.mjs','tools/artifact.mjs','src/lib/redaction.mjs']){
  await mkdir(dirname(join(portable,file)),{recursive:true});await copyFile(join(root,file),join(portable,file));
 }
 const pc=join(portable,'tools','blastmap.mjs');
 let result=run(pc,portable,'--version');assert.equal(result.status,0,result.stderr);
 assert.equal(result.stdout.trim(),`MCPscope package version unavailable (scanner rules ${VERSION})`);
 await writeFile(join(portable,'START-HERE.md'),`# MCPscope local workbench ${manifest.version}\n\nGenerated portable package instructions.\n`);
 result=run(pc,portable,'--version');assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
 assert.equal(result.stdout.trim(),`MCPscope package ${manifest.version} (scanner rules ${VERSION})`);
 await writeFile(join(portable,'START-HERE.md'),'# MCPscope local workbench SYNTHETIC_NOT_VERSION\n');
 const invalid=run(pc,portable,'--version');assert.equal(invalid.status,0,invalid.stderr);assert.match(invalid.stdout,/version unavailable/);assert.ok(!invalid.stdout.includes('SYNTHETIC_NOT_VERSION'));
 const help=run(pc,portable,'--help');assert.equal(help.status,0,help.stderr);assert.match(help.stdout,/node server\.mjs/);
}));
test('unsupported or malformed existing command invocations remain errors',async()=>isolated(async cwd=>{
 for(const args of [['bogus'],['--version','extra'],['help','bogus'],['scan'],['scan','fixture.json','--help'],['diff'],['report']]){
  const x=run(cli,cwd,...args);assert.equal(x.status,1,JSON.stringify(args));assert.match(x.stderr,/SCAN_ERROR/);
 }
 assert.deepEqual(await readdir(cwd),[]);
}));
