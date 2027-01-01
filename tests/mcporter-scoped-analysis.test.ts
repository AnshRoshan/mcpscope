import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
import {parseRecordedScope,inspectTools,inspectResults} from '../src/lib/analysis';
import {summarizeToolMetrics} from '../src/lib/metrics';
const t='2026-05-16T12:00:00.000Z',u='2026-05-16T12:00:00.100Z';
const row=(server:string,dir:string,rpc:object,ts=t)=>({...rpc,_meta:{server,dir,ts}});
const list=(id:string|number,params?:object)=>({jsonrpc:'2.0',id,method:'tools/list',...(params?{params}:{})});
const result=(id:string|number,body:object)=>({jsonrpc:'2.0',id,result:body});
const call=(id:string|number)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture'}});
const tool=(type:string,description='fixture')=>({name:'fixture',description,inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type}},required:['value']}});
const normalize=(rows:unknown[])=>normalizeMcporterRecording(rows.map(x=>JSON.stringify(x)).join('\n'));
test('independent scopes pair typed IDs and validate same-name definitions and metrics independently',()=>{
 const out=normalize([row('A','send',list(1)),row('B','send',list(1)),row('A','recv',list(1)),row('A','recv',result(1,{tools:[tool('integer')]}),u),row('B','recv',result(1,{tools:[tool('string')]}),u),row('A','send',result(1,{tools:[tool('boolean')]}),u),row('A','send',call(2)),row('B','send',call(2)),row('A','recv',call(2)),row('A','recv',result(2,{structuredContent:{value:7}}),u),row('B','recv',result(2,{structuredContent:{value:'ok'}}),u),row('A','send',result(2,{structuredContent:{value:true}}),u)]);
 const captures=out.scopes.map(parseRecordedScope);assert.equal(captures.length,3);
 for(const cap of captures){assert.equal(cap.surfaceObserved,true);assert.equal(cap.surfaceCoverage,'observed');assert.equal(cap.tools.length,1);assert.deepEqual(cap.frames.map(f=>f.status),['ok','ok']);assert.deepEqual(cap.frames.map(f=>f.durationMs),[100,100]);assert.deepEqual(inspectTools(cap.tools).violations,[]);assert.deepEqual(inspectResults(cap.frames,cap.tools),[]);const metrics=summarizeToolMetrics(cap.frames);assert.equal(metrics[0].calls,1);assert.equal(metrics[0].matched,1);assert.equal(metrics[0].p50,100);}
});
test('wrong scope replies and intervening same-server lifecycle cannot become matched or establish empty surface',()=>{
 const out=normalize([row('A','send',list(1)),row('B','recv',result(1,{tools:[]})),row('A','send',result(1,{tools:[]})),row('B','lifecycle',{method:'$transport/close'}),row('A','send',call(2)),row('A','recv',result(2,{structuredContent:{value:7}}),u),row('A','lifecycle',{method:'$transport/close'}),row('A','recv',result(1,{tools:[]}),u)]);
 const [a,b,reverse]=out.scopes.map(parseRecordedScope);assert.deepEqual(a.frames.map(x=>x.status),['ambiguous','ok']);assert.deepEqual(a.frames.map(x=>x.durationMs),[null,100]);assert.match(a.anomalies.join(' '),/lifecycle/);assert.equal(a.surfaceObserved,false);
 for(const cap of [b,reverse]){assert.equal(cap.surfaceObserved,false);assert.equal(cap.frames.length,0);assert.match(cap.anomalies.join(' '),/orphan/);}
});
test('masked id collisions pair by opaque metadata and raw-different masked catalogs remain distinct',()=>{
 const one='sk-SYNTHETIC_ONE_123456',two='sk-SYNTHETIC_TWO_123456';
 const cap=parseRecordedScope(normalize([row('A','send',list(one)),row('A','send',list(two)),row('A','recv',result(one,{tools:[tool('integer',one)]})),row('A','recv',result(two,{tools:[tool('integer',two)]})),row('A','send',list(3)),row('A','recv',result(3,{tools:[tool('integer',one)]}))]).scopes[0]);
 assert.deepEqual(cap.frames.map(x=>x.status),['ok','ok','ok']);assert.deepEqual(cap.frames.map(x=>x.rpcId),['[REDACTED]','[REDACTED]','3']);assert.equal(cap.tools.length,2);assert.ok(inspectTools(cap.tools).violations.some(v=>v.rule==='MCP-TOOL-NAME-AMBIGUOUS'));const serialized=JSON.stringify(cap);assert.ok(!serialized.includes(one));assert.ok(!serialized.includes(two));assert.ok(!serialized.includes('catalog-1'));assert.ok(!serialized.includes('server-1:send:id-'));
});
test('empty explicit response pins evidence and known paginated terminal empty remains uncertain',()=>{
 for(const [params,coverage] of [[undefined,'observed'],[{cursor:'SYNTHETIC_CURSOR'},'pagination-observed']] as const){const cap=parseRecordedScope(normalize([row('A','send',list(1,params)),row('A','recv',result(1,{tools:[]}))]).scopes[0]);assert.equal(cap.surfaceObserved,true);assert.equal(cap.surfaceCoverage,coverage);assert.deepEqual(cap.tools,[]);}
 const cap=parseRecordedScope(normalize([row('A','send',list(1),u),row('A','recv',result(1,{tools:[]}),t)]).scopes[0]);assert.equal(cap.frames[0].durationMs,null);
});
