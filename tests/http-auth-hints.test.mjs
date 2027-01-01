import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {scan,html,compare} from '../tools/engine.mjs';
import {validateArtifact,projectBaseline} from '../tools/artifact.mjs';
import {start} from '../server.mjs';

const marker='PRIVATE_SYNTHETIC_AUTH_CANARY';
const url='https://fixture.invalid/mcp';
const headers={['X-'+marker]:marker,Authorization:'Bearer '+marker};
const fixture=()=>({url,headers,oauthClientId:marker,oauthScopes:[marker],oauthPublicClient:false,oauthGrantType:'client_credentials',oidc:true,tools:['*']});
const evidence=report=>{const {httpAuthHints,...coverage}=report.coverage;return {...report,coverage};};
const baselineKeys=['fingerprints','rulesVersion','schemaVersion','score','truncated'];
const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8',timeout:5000});

test('HTTP markers count declarations, not credentials, and leave scores, fingerprints and baseline projection unchanged',()=>{
 const ref=scan({mcpServers:{fixture:{url,tools:['*']}}}),actual=scan({mcpServers:{fixture:fixture()}});
 assert.deepEqual(actual.coverage.httpAuthHints,{httpServers:1,headerServers:1,headerEntries:2,oauthHintServers:1,oidcRequestedServers:1});
 assert.deepEqual(evidence(actual),evidence(ref));
 assert.deepEqual(compare(ref,actual),{resolved:[],new:[],persisted:ref.findings.map(f=>f.fingerprint),scoreDelta:0});
 assert.deepEqual(projectBaseline(actual),projectBaseline(ref));
 assert.deepEqual(Object.keys(projectBaseline(actual)).sort(),baselineKeys);
 assert.ok(actual.findings.some(f=>f.ruleId==='remote-transport'));
 assert.equal(actual.credentialRefs.length,0);
 assert.ok(!JSON.stringify(actual).includes(marker));
 assert.ok(!html(actual).includes(marker));
 assert.match(html(actual),/HTTP declarations: 1; servers with explicit headers: 1 \(2 entries\); OAuth-related settings: 1; OIDC requested: 1/);
 assert.match(html(actual),/Actual authentication, credentials, permissions and client policy were not checked/);
});

test('HTTP(S), legacy SSE, empty headers, OAuth nested and flat fields count once per server; custom/stdio excluded',()=>{
 const servers={
  a:{url,headers:{},oauth:{clientId:'synthetic-id'},oauthClientId:'another-id',oidc:false},
  b:{url:'http://fixture.invalid/sse',type:'sse',headers:{'X-Mode':'noncredential'},oauthScopes:['read']},
  c:{url,headers:{'Accept':''},oidc:true},
  d:{url:'wss://fixture.invalid/mcp',headers:{'X-Other':'value'}},
  e:{command:'SYNTHETIC_NOT_EXECUTED',oidc:true},
  f:{url}
 };
 const report=scan({servers});
 assert.deepEqual(report.coverage.httpAuthHints,{httpServers:4,headerServers:2,headerEntries:2,oauthHintServers:2,oidcRequestedServers:1});
 assert.equal(scan({mcpServers:{custom:servers.d,local:servers.e}}).coverage.httpAuthHints,undefined);
 assert.equal(validateArtifact(report),report);
});

test('known malformed HTTP declaration fields are refused with no input details; bounds apply to headers and scopes',()=>{
 const invalid=[
  {headers:[marker]},{headers:{Authorization:{secret:marker}}},{headers:{' ':marker}},
  {headers:{'bad field':marker}},{headers:{'X-Field\n':marker}},
  {headers:{'X-Field':marker+'\r\nX-Other: fake'}},{headers:{'X-Field':marker+'\u0000'}},
  {headers:{Authorization:marker,authorization:'different'}},
  {headers:Object.fromEntries(Array.from({length:201},(_,i)=>['k'+i,'v']))},
  {oauth:null},{oauth:{}},{oauth:{clientId:[]}},{oauthClientId:''},{oauthScopes:[]},
  {oauthScopes:[1]},{oauthScopes:Array.from({length:201},()=>marker)},
  {oauthPublicClient:marker},{oauthGrantType:marker},{oidc:marker}
 ];
 for(const fields of invalid){
  assert.throws(()=>scan({mcpServers:{fixture:{url,...fields}}}),{message:'Malformed HTTP header or authorization declaration'});
 }
 const validHeaders={'X-Nonauth':'value\twith tab','X-Ref':'Bearer ${input:synthetic}','X-Empty':'','X-Custom_Name':'general'};
 const counts=scan({mcpServers:{fixture:{url,headers:validHeaders}}}).coverage.httpAuthHints;
 assert.equal(counts.headerEntries,4,'do not reject unresolved placeholders, optional tabs or empty values');
 const maxHeaders=Object.fromEntries(Array.from({length:200},(_,i)=>['k'+i,'v']));
 assert.equal(scan({mcpServers:{fixture:{url,headers:maxHeaders}}}).coverage.httpAuthHints.headerEntries,200);
 const maxServers=Object.fromEntries(Array.from({length:100},(_,i)=>['s'+i,{url}]));
 assert.equal(scan({mcpServers:maxServers}).coverage.httpAuthHints.httpServers,100);
});

test('artifact validator enforces optional metadata shape and counts while older reports and baseline projection remain compatible',()=>{
 const report=scan({mcpServers:{fixture:fixture()}});
 const old={...report,coverage:{...report.coverage}};delete old.coverage.httpAuthHints;
 assert.equal(validateArtifact(old),old);
 assert.deepEqual(projectBaseline(report),projectBaseline(old));
 for(const patch of [{httpServers:0},{httpServers:2},{headerServers:2},{headerEntries:0},{headerEntries:201},{oauthHintServers:2},{oidcRequestedServers:2},{extra:marker}]){
  const bad={...report,coverage:{...report.coverage,httpAuthHints:{...report.coverage.httpAuthHints,...patch}}};
  assert.throws(()=>validateArtifact(bad),{message:'Invalid artifact'});
  assert.throws(()=>projectBaseline(bad),{message:'Invalid artifact'});
 }
});

test('CLI emits count-only HTML/JSON/text, rejects malformed input and validates optional metadata',async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-auth-hints-'));
 const paths=['config','review','html','old','bad'].map(n=>join(tmp,n));const [config,review,page,old,bad]=paths;
 try{
  const input={mcpServers:{fixture:fixture()}};await writeFile(config,JSON.stringify(input));
  const result=run('scan',config,'--artifact',review,'--out',page);
  assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/servers with explicit headers: 1 \(2 entries\)/);
  const raw=await readFile(review,'utf8'),rendered=await readFile(page,'utf8');
  for(const text of [raw,rendered,result.stdout,result.stderr])assert.ok(!text.includes(marker));
  const report=JSON.parse(raw);assert.deepEqual(report,JSON.parse(JSON.stringify(scan(input))));
  delete report.coverage.httpAuthHints;await writeFile(old,JSON.stringify(report));assert.equal(run('diff',review,old).status,0);
  report.coverage.httpAuthHints={httpServers:1,headerServers:1,headerEntries:201,oauthHintServers:1,oidcRequestedServers:1};await writeFile(bad,JSON.stringify(report));assert.equal(run('diff',review,bad).status,1);
  await writeFile(config,JSON.stringify({mcpServers:{fixture:{url,headers:{[marker]:[]}}}}));const invalid=run('scan',config);assert.equal(invalid.status,1);assert.ok(!invalid.stderr.includes(marker));
 }finally{for(const path of paths)await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});await rmdir(tmp);}
});

test('actual loopback worker reports aggregate header/auth evidence with zero configured-endpoint connections',async()=>{
 let connections=0,requests=0;
 const sentinel=createServer((_req,res)=>{requests++;res.writeHead(503);res.end();});sentinel.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{sentinel.once('error',reject);sentinel.listen(0,'127.0.0.1',resolve);});
 let app;
 try{
  app=await start(0);
  const base='http://127.0.0.1:'+app.address().port;
  const input={mcpServers:{fixture:{...fixture(),url:'http://127.0.0.1:'+sentinel.address().port+'/synthetic'}}};
  const send=value=>fetch(base+'/api/config-review',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(value)});
  const response=await send(input);assert.equal(response.status,200);const raw=await response.text();
  assert.ok(!raw.includes(marker));assert.deepEqual(JSON.parse(raw),JSON.parse(JSON.stringify(scan(input))));
  const invalid=await send({mcpServers:{fixture:{...input.mcpServers.fixture,oauth:marker}}});
  assert.equal(invalid.status,400);assert.ok(!(await invalid.text()).includes(marker));
  const ambiguous=await send({mcpServers:{fixture:{...input.mcpServers.fixture,headers:{Authorization:marker,authorization:'different'}}}});
  assert.equal(ambiguous.status,400);assert.ok(!(await ambiguous.text()).includes(marker));
  assert.equal(connections,0);assert.equal(requests,0);
 }finally{
  if(app){app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
  sentinel.closeAllConnections();await new Promise(resolve=>sentinel.close(resolve));
 }
});