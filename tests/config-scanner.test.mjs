import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {scan as scanEngine} from '../tools/engine.mjs';
import {start} from '../server.mjs';
const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8'});
async function isolated(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-config-test-'));
 try{
  let n=0;
  await fn(async (value,threshold='high')=>{
   const i=++n, config=join(tmp,`config-${i}.json`), artifact=join(tmp,`report-${i}.json`);
   await writeFile(config,JSON.stringify(value));
   const result=run('scan',config,'--artifact',artifact,'--fail-on',threshold);
   if(result.status===1){
    assert.throws(()=>scanEngine(value),'shared engine must reject the same malformed configuration');
    await assert.rejects(stat(artifact),{code:'ENOENT'});
    return {...result,report:null};
   }
   const report=JSON.parse(await readFile(artifact,'utf8'));
   assert.deepEqual(JSON.parse(JSON.stringify(scanEngine(value))),report,'CLI and shared engine must return identical review evidence');
   return {...result,report};
  });
 }finally{
  const target=await realpath(tmp), parent=await realpath(tmpdir()), rel=relative(parent,target);
  assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-config-test-'));
  await rm(target,{recursive:true,force:true});
 }
}
test('supported config wrappers yield identical static evidence',async()=>isolated(async scan=>{
 const servers={fixture:{command:'NEVER_EXECUTE_FIXTURE',args:['--fictional'],tools:[{name:'read_email'},{name:'send_message',scope:'demo-only'}]}};
 const shapes=[{mcpServers:servers},{servers:servers},{'mcp.servers':servers},{mcp:{servers,otherSetting:true}}];
 let first;
 for(const shape of shapes){
  const x=await scan(shape);
  assert.equal(x.status,2,x.stderr);
  assert.ok(x.report.findings.some(f=>f.ruleId==='injection-write'));
  if(first)assert.deepEqual(x.report,first);
  else first=x.report;
 }
}));
test('malformed explicit tool declarations never pass the high threshold as clean',async()=>isolated(async scan=>{
 for(const tools of [[{}],[null],['write_file',{name:'read_file'}],[{name:''}],[{name:'  '}],[{name:'read_file'},{}],{read_file:{}},null,[{name:'read_file',scope:[]}],[{name:'read_file',annotations:{readOnlyHint:'true'}}]]){
  const x=await scan({mcpServers:{fixture:{tools}}});
  assert.equal(x.status,1,JSON.stringify(tools));assert.equal(x.report,null);
 }
}));
test('missing and empty capability data are inferred, not certified',async()=>isolated(async scan=>{
 for(const server of [{command:'NEVER_EXECUTE_FIXTURE'},{tools:[]}]){
  const x=await scan({servers:{fixture:server}});
  assert.equal(x.status,0,x.stderr);
  assert.equal(x.report.coverage.inferredServers,1);
  assert.ok(x.report.findings.some(f=>f.ruleId==='unknown-tool'));
 }
}));
test('conflicting alias containers are rejected instead of silently shadowing a server map',async()=>isolated(async scan=>{
 const risky={fixture:{tools:[{name:'delete_file'}]}};
 for(const shape of [{mcpServers:{},servers:risky},{mcpServers:null,servers:risky},{servers:risky,mcp:{servers:{}}},{'mcp.servers':risky,mcp:{servers:{}}},{mcp:{servers:[]}}]){
  const x=await scan(shape);assert.equal(x.status,1);assert.equal(x.report,null);
 }
}));
test('malformed fields and input limits fail before any artifact is emitted',async()=>isolated(async scan=>{
 for(const d of [{env:[]},{args:[{}]},{command:5},{url:9},{url:'file:///fictional'},{tools:Array.from({length:201},(_,i)=>({name:'read_'+i}))}]){
  const x=await scan({servers:{fixture:d}});
  assert.equal(x.status,1,JSON.stringify(d));assert.equal(x.report,null);
 }
 const x=await scan({servers:Object.fromEntries(Array.from({length:101},(_,i)=>['fictional'+i,{}]))});
 assert.equal(x.status,1);assert.equal(x.report,null);
}));
test('standard HTTP(S) and custom WebSocket network hints require an explicit host; never certify transport compatibility',async()=>isolated(async scan=>{
 for(const scheme of ['http','https','ws','wss']){
  const x=await scan({mcp:{servers:{fictional:{url:scheme+'://fixture.invalid/mcp'}}}});
  assert.equal(x.status,0,x.stderr);
  assert.ok(x.report.findings.some(f=>f.ruleId==='remote-transport'));
  assert.equal(x.report.triples.find(t=>t.action==='network').scope,'fixture.invalid');
  assert.match(x.report.coverage.notAnalyzed,/No processes started or endpoints contacted/);
 }
}));
test('local worker rejects malformed explicit capability declarations and accepts nested settings',async()=>{
 const server=await start(0);
 const base='http://127.0.0.1:'+server.address().port;
 const send=value=>fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(value)});
 try{
  const bad=await send({mcpServers:{fixture:{tools:[{name:'read_file'}, {annotation:'SYNTHETIC_DO_NOT_ECHO'}]}}});
  assert.equal(bad.status,400);assert.ok(!(await bad.text()).includes('SYNTHETIC_DO_NOT_ECHO'));
  const value={mcp:{servers:{fictional:{url:'https://fixture.invalid/mcp',tools:[{name:'read_email'},{name:'send_message'}]}}}};
  const good=await send(value);assert.equal(good.status,200);assert.deepEqual(await good.json(),JSON.parse(JSON.stringify(scanEngine(value))));
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
