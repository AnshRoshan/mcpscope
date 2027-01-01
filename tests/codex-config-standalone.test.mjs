import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,realpath,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
test('actual packaged Node-only Codex TOML worker includes reviewed dependency notice and emits original count-only result',{timeout:30000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-codex-package-')),pack=join(tmp,'app');
 const run=(args,cwd=process.cwd())=>spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:15000});
 try{
  const fixture=join(process.cwd(),'docs','examples','codex-mcp.toml');
  const expected=run(['tools/blastmap.mjs','codex-config',fixture]);assert.equal(expected.status,0,expected.stderr);
  const p=run(['scripts/package-standalone.mjs','--out',pack]);assert.equal(p.status,0,p.stderr);
  await assert.rejects(stat(join(pack,'node_modules')),{code:'ENOENT'});
  const verify=run([join(pack,'verify-package.mjs')],tmp);assert.equal(verify.status,0,verify.stderr);
  const manifests=JSON.parse(await readFile(join(pack,'FILES.sha256.json'),'utf8'));assert.ok(Object.hasOwn(manifests,'tools/codex-config-worker.mjs')&&Object.hasOwn(manifests,'tools/codex-config-client.mjs'));
  const notices=JSON.parse(await readFile(join(pack,'THIRD-PARTY-NOTICES.json'),'utf8'));const parser=notices.find(n=>n.name==='smol-toml');assert.equal(parser.version,'1.9.1');assert.equal(parser.license,'BSD-3-Clause');assert.ok(parser.files.length);
  const actual=run([join(pack,'tools','blastmap.mjs'),'codex-config',fixture],tmp);
  assert.equal(actual.status,0,actual.stderr);assert.deepEqual(JSON.parse(actual.stdout),JSON.parse(expected.stdout));assert.ok(!actual.stdout.includes('FICTIONAL_PRIVATE'));
 }finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-codex-package-'));await rm(target,{recursive:true,force:true});}
});
