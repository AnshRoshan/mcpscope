import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {join,relative,isAbsolute,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {reviewPortability as review} from '../tools/client-portability.mjs';
const cli=fileURLToPath(new URL('../tools/blastmap.mjs',import.meta.url)),fixture=fileURLToPath(new URL('../docs/examples/editor-portability.json',import.meta.url));
const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
const codes=r=>r.observations.map(x=>x.code);
test('documented example gives reproducible count-only review, independent of risk scan',()=>{
 const result=run(['portability',fixture]);assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
 const r=JSON.parse(result.stdout);assert.equal(r.serverCount,2);assert.equal(r.inputMapping,'servers');assert.equal(r.status,'review-needed');
 assert.deepEqual(codes(r),['rootMapping','rootInputs','environmentFile','inputExpression','editorEnvironment','workspaceExpression','serverSandbox','oauthShape']);
 assert.deepEqual(r,review(JSON.parse(readFileSync(fixture,'utf8'))));for(const marker of ['localDemo','remoteDemo','example.invalid','fictional-tag','fictional-program','fictional-client','DEMO_MODE','example.env'])assert.ok(!result.stdout.includes(marker),marker);
});
test('clean common subset is not certified and never resolves variable names/defaults or host values',()=>{
 const cfg={mcpServers:{SYNTHETIC_A:{type:'stdio',command:'fictional',args:['${SYNTHETIC_A}','${SYNTHETIC_A:-SYNTHETIC_DEFAULT}'],tools:['*']},SYNTHETIC_B:{type:'http',url:'https://example.invalid',headers:{SYNTHETIC_HEADER:'Bearer ${SYNTHETIC_TOKEN}'}}}};
 const r=review(cfg);assert.deepEqual(r.observations,[]);assert.equal(r.status,'no-listed-differences');assert.match(r.boundary,/not a compatibility verdict/);assert.ok(!JSON.stringify(r).includes('SYNTHETIC'));
});
test('flag only known characteristics, group repeated references per server and preserve scope',()=>{
 const unknown='${unknown:thing}',a={type:'stdio',command:'x',args:['${input:a}', '${input:a}',unknown],cwd:'${workspaceFolder}',env:{A:0,B:null},dev:{watch:['private']},sandboxEnabled:false,metadata:'private'};
 const b={type:'sse',command:'fake',args:7,url:'pipe:///private',envFile:'private',headers:{a:1},tools:[{name:'secret'}],auth:{secret:'private'}};
 const r=review({inputs:[],sandbox:{},other:1,mcpServers:{a,b,c:{...a},d:{type:'strange'},e:{}}});
 const c=Object.fromEntries(r.observations.map(x=>[x.code,x.serverCount??null]));
 for(const key of ['rootInputs','rootSandbox','extraRoot'])assert.equal(c[key],null);
 for(const key of ['serverFields','inputExpression','environmentValue','workspaceExpression','development','serverSandbox','workingDirectory','unexaminedBindings'])assert.equal(c[key],2,key);
 for(const key of ['otherTransport','missingTransport','transportShape','localSocket','environmentFile','headerShape','serverArguments','toolsShape','oauthShape'])assert.equal(c[key],1,key);
 assert.ok(!JSON.stringify(r).includes('private'));assert.ok(!JSON.stringify(r).includes('pipe:///'));
});
test('standalone wrapper and bounded strict input required; malformed input never echoes contents',()=>{
 const temp=mkdtempSync(join(tmpdir(),'mcpscope-portability-'));try{
  for(const [i,bad] of [Buffer.from('{SYNTHETIC_PRIVATE'),Buffer.from([0xff]),Buffer.alloc(200001,65),'{"servers":{},"mcpServers":{}}','{"servers":{},"mcp":{"servers":{}}}','{"mcp.servers":{}}','{"servers":[]}','{"servers":{"foo":null}}','{"servers":{"":{}}}',JSON.stringify({servers:Object.fromEntries(Array.from({length:101},(_,i)=>[String(i),{}]))})].entries()){
   const file=join(temp,'SYNTHETIC_FILENAME'+i);writeFileSync(file,bad);const r=run(['portability',file]);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.doesNotMatch(r.stderr,/SYNTHETIC/);
  }
  assert.match(run(['help','portability']).stdout,/Count-only/);assert.equal(run(['portability',fixture,'extra']).status,1);
 }finally{const p=realpathSync(temp),rel=relative(realpathSync(tmpdir()),p);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(p).startsWith('mcpscope-portability-'));rmSync(p,{recursive:true,force:true});}
});
test('never follows referenced files, evaluates shell text, or treats mapping as a client fingerprint',()=>{
 const cfg={mcpServers:{demo:{command:'${env:FAKE_COMMAND}',args:['${input:x}','${weird','${X:-${Y}}'],envFile:'this-file-does-not-exist',env:{KEY:'${command:doNotRun}'}}}};
 const r=review(cfg);assert.equal(r.inputMapping,'mcpServers');assert.ok(codes(r).includes('missingTransport'));assert.ok(codes(r).includes('unexaminedBindings'));assert.ok(codes(r).includes('environmentFile'));assert.ok(!JSON.stringify(r).includes('doNotRun'));
});
test('source-backed compatibility matrix matches adapter and actual CLI without exposing inputs',()=>{
 const matrix=JSON.parse(readFileSync(new URL('../docs/examples/portability-matrix.json',import.meta.url),'utf8'));
 const tmp=mkdtempSync(join(tmpdir(),'mcpscope-portability-'));
 try{
  for(const [i,c] of matrix.cases.entries()){
   const actual=review(c.config),file=join(tmp,'matrix-'+i+'.json');writeFileSync(file,JSON.stringify(c.config));
   assert.deepEqual(codes(actual),c.expected,c.name);
   const r=run(['portability',file]);assert.equal(r.status,0,c.name+' '+r.stderr);assert.deepEqual(JSON.parse(r.stdout),actual,c.name);
   assert.equal(actual.serverCount,Object.keys(c.config.mcpServers??c.config.servers).length);
   for(const hint of actual.observations){
    if(hint.scope==='file')assert.ok(!Object.hasOwn(hint,'serverCount'));
    else{assert.equal(hint.serverCount,c.expectedServerCounts?.[hint.code]??1,c.name+': '+hint.code);assert.ok(hint.serverCount<=actual.serverCount);}
   }
   for(const marker of ['FICTIONAL_SCOPE','FICTIONAL_ENDPOINT','FICTIONAL_CLIENT','FICTIONAL_PROMPT','FICTIONAL_COMMAND','fictional-private','fictional.DoNotRun','fictional-path','example.invalid'])assert.ok(!r.stdout.includes(marker),c.name+': '+marker);
  }
 }finally{const p=realpathSync(tmp),rel=relative(realpathSync(tmpdir()),p);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(p).startsWith('mcpscope-portability-'));rmSync(p,{recursive:true,force:true});}
});
test('every documented editor context name is flagged individually, with no name resolution',()=>{
 const literals=['userHome','workspaceFolder','workspaceFolderBasename','file','fileWorkspaceFolder','relativeFile','relativeFileDirname','fileBasename','fileBasenameNoExtension','fileExtname','fileDirname','fileDirnameBasename','cwd','lineNumber','columnNumber','selectedText','execPath','defaultBuildTask','pathSeparator','/','workspaceFolder:FICTIONAL_SCOPE','command:FICTIONAL_ACTION','config:FICTIONAL_SETTING'];
 for(const name of literals){
  const value=review({mcpServers:{fictional:{type:'stdio',command:'x',args:['${'+name+'}']}}});
  assert.deepEqual(codes(value),['workspaceExpression'],name);
  assert.match(value.observations[0].guidance,/may have another meaning/);
 }
});
test('hint counts are per distinct server, ordered deterministically and bounded at 100',()=>{
 const entries=Array.from({length:100},(_,i)=>['SECRET_SYNTHETIC_ID_'+i,{type:'http',url:'${UNRESOLVED_URL}',headers:{A:'${input:PRIVATE_ID}',B:'${input:PRIVATE_ID}'}}]);
 const first=review({mcpServers:Object.fromEntries(entries)}),reversed=review({mcpServers:Object.fromEntries([...entries].reverse())});
 assert.deepEqual(first,reversed);assert.deepEqual(first.observations.map(({code,serverCount})=>({code,serverCount})),[{code:'inputExpression',serverCount:100},{code:'bindingLocation',serverCount:100}]);
 for(const secret of ['SECRET_SYNTHETIC_ID','UNRESOLVED_URL','PRIVATE_ID'])assert.ok(!JSON.stringify(first).includes(secret));
 assert.throws(()=>review({mcpServers:Object.fromEntries([...entries,['extra',entries[0][1]]])}),/oversized/);
 const maps=[
  {a:{type:'http',url:'https://example.invalid',headers:{Authorization:'a',authorization:'b'}}},
  {a:{type:'http',url:'https://example.invalid',headers:{'X-Mode':'a\tb'}}}
 ];
 assert.deepEqual(codes(review({mcpServers:maps[0]})),['headerShape']);assert.deepEqual(codes(review({mcpServers:maps[1]})),[]);
});
