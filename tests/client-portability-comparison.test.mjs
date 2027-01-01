import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PORTABILITY_HINTS,reviewPortability} from '../tools/client-portability.mjs';
import {projectPortabilitySnapshot,comparePortabilitySnapshots} from '../tools/portability-comparison.mjs';

const marker='FICTIONAL_PRIVATE_COMPARISON';
const before=()=>({servers:{[marker+'A']:{type:'stdio',command:marker,args:['${input:'+marker+'}','${workspaceFolder}'],envFile:marker,sandboxEnabled:true},[marker+'B']:{type:'http',url:'https://fixture.invalid/'+marker,headers:{Authorization:marker,authorization:marker}}},inputs:[{id:marker,type:'promptString'}]});
const after=()=>({mcpServers:{[marker+'C']:{type:'stdio',command:marker,args:['${workspaceFolder}']},[marker+'D']:{type:'stdio',command:marker},[marker+'E']:{type:'http',url:'https://fixture.invalid/'+marker,headers:{Authorization:marker}}}});
test('same documented target compares file presence independently from per-server count deltas and denominators',()=>{
 const a=reviewPortability(before()),b=reviewPortability(after());
 const first=projectPortabilitySnapshot(a),second=projectPortabilitySnapshot(b),report=comparePortabilitySnapshots(first,second);
 assert.deepEqual(report.before,{inputMapping:'servers',serverCount:2,status:'review-needed',fileHintGroups:2,serverHintGroups:5});
 assert.deepEqual(report.after,{inputMapping:'mcpServers',serverCount:3,status:'review-needed',fileHintGroups:0,serverHintGroups:1});
 assert.deepEqual(report.fileHints.find(h=>h.code==='rootMapping'),{code:'rootMapping',beforePresent:true,afterPresent:false});
 assert.deepEqual(report.fileHints.find(h=>h.code==='rootInputs'),{code:'rootInputs',beforePresent:true,afterPresent:false});
 assert.deepEqual(report.serverHints.find(h=>h.code==='headerShape'),{code:'headerShape',beforeCount:1,afterCount:0,delta:-1});
 assert.deepEqual(report.serverHints.find(h=>h.code==='workspaceExpression'),{code:'workspaceExpression',beforeCount:1,afterCount:1,delta:0});
 assert.deepEqual(report.serverHints.find(h=>h.code==='toolsShape'),{code:'toolsShape',beforeCount:0,afterCount:0,delta:0});
 assert.deepEqual(report.fileHints.map(h=>h.code),PORTABILITY_HINTS.filter(h=>h.scope==='file').map(h=>h.code));
 assert.deepEqual(report.serverHints.map(h=>h.code),PORTABILITY_HINTS.filter(h=>h.scope==='server').map(h=>h.code));
 assert.equal(report.preflightVersion,1);assert.equal(report.target,a.target);
 assert.doesNotMatch(JSON.stringify(report),new RegExp(marker));assert.doesNotMatch(JSON.stringify(report),/fixture\.invalid|serverName|credentialRefs|fingerprints/);
 assert.ok(!Object.hasOwn(report,'score')&&!Object.hasOwn(report,'findings'));assert.match(report.boundary,/Equal counts do not establish identical servers; fewer counts do not prove remediation/);
 assert.deepEqual(comparePortabilitySnapshots(second,first).serverHints.map(h=>h.delta),report.serverHints.map(h=>h.delta===0?0:-h.delta));
});
test('all fixed categories retained at zero, explicit empty mappings differ only in listed root hint, same counts do not match identities',()=>{
 const empty=reviewPortability({mcpServers:{}}),editor=reviewPortability({servers:{}});
 const comp=comparePortabilitySnapshots(empty,editor);
 assert.equal(comp.before.serverCount,0);assert.equal(comp.after.serverCount,0);
 assert.equal(comp.before.status,'no-listed-differences');assert.equal(comp.after.status,'review-needed');assert.ok(comp.serverHints.every(h=>h.beforeCount===0&&h.afterCount===0&&h.delta===0));
 assert.deepEqual(comp.fileHints.filter(h=>h.beforePresent||h.afterPresent),[{code:'rootMapping',beforePresent:false,afterPresent:true}]);
 const one=reviewPortability({mcpServers:{secretA:{type:'stdio',command:'fixture',cwd:'fixture'}}}),two=reviewPortability({mcpServers:{secretB:{type:'stdio',command:'fixture',cwd:'other'}}});
 const same=comparePortabilitySnapshots(one,two);
 assert.ok(same.serverHints.every(h=>h.delta===0));assert.match(same.boundary,/Equal counts do not establish identical servers/);assert.doesNotMatch(JSON.stringify(same),/secretA|secretB/);
});
test('documented fictional before and after excerpts reproduce the different denominators and unchanged workspace hint',async()=>{
 const load=async filename=>JSON.parse(await readFile(new URL('../docs/examples/'+filename,import.meta.url),'utf8'));
 const a=reviewPortability(await load('editor-portability.json')),b=reviewPortability(await load('portability-after.json'));
 const report=comparePortabilitySnapshots(a,b);
 assert.equal(a.serverCount,2);assert.equal(b.serverCount,3);assert.equal(a.observations.length,8);assert.equal(b.observations.length,1);
 assert.deepEqual(report.serverHints.find(h=>h.code==='workspaceExpression'),{code:'workspaceExpression',beforeCount:1,afterCount:1,delta:0});
 assert.deepEqual(report.fileHints.find(h=>h.code==='rootInputs'),{code:'rootInputs',beforePresent:true,afterPresent:false});
});
test('pinning copies only allowlisted counts and canonical hint codes; malformed or mixed evidence never becomes comparison',()=>{
 const report=reviewPortability(before());
 report.raw=marker;report.observations[0].guidance=marker;report.observations[1].identifier=marker;
 const snapshot=projectPortabilitySnapshot(report);
 assert.doesNotMatch(JSON.stringify(snapshot),new RegExp(marker));assert.ok(!Object.hasOwn(snapshot.observations[0],'guidance'));
 const saved=JSON.stringify(snapshot);report.observations[0].code=marker;assert.equal(JSON.stringify(snapshot),saved);
 const mutations=[
  r=>{r.version=2},r=>{r.target='other'},r=>{r.inputMapping='unknown'},r=>{r.serverCount=101},
  r=>{r.status='no-listed-differences'},r=>{r.observations[0].code='toString'},r=>{r.observations[0].scope='server'},
  r=>{r.observations[0].serverCount=1},r=>{r.observations.push(r.observations[0])},r=>{r.observations.shift()},
  r=>{r.observations.find(h=>h.scope==='server').serverCount=0},r=>{r.observations.find(h=>h.scope==='server').serverCount=3},
  r=>{r.observations.find(h=>h.scope==='server').serverCount=0.5}
 ];
 for(const mutate of mutations){const bad=reviewPortability(before());mutate(bad);assert.throws(()=>comparePortabilitySnapshots(snapshot,bad),/Incompatible or invalid/);}
 assert.throws(()=>comparePortabilitySnapshots(null,snapshot),/Incompatible or invalid/);
 assert.throws(()=>reviewPortability({mcpServers:{},servers:{}}),/standalone/);
 assert.throws(()=>reviewPortability({mcpServers:Object.fromEntries(Array.from({length:101},(_,i)=>[String(i),{}]))}),/oversized/);
});
