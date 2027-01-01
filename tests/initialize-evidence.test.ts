import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,parseRecordedScope} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
import {summarizeInitializeEvidence,legacyInitializeVersions} from '../src/lib/initialize-evidence';
const req=(id:unknown,version:unknown)=>({jsonrpc:'2.0',id,method:'initialize',params:{protocolVersion:version,clientInfo:{name:'FICTIONAL_PRIVATE_CLIENT'}}});
const res=(id:unknown,version:unknown)=>({jsonrpc:'2.0',id,result:{protocolVersion:version,serverInfo:{name:'FICTIONAL_PRIVATE_SERVER'}}});
const parse=(rows:unknown[])=>parseCapture(JSON.stringify(rows));
test('explicit matched initialize fields count only known historical labels and classify all other fields',()=>{
 const c=parse([req(1,'2025-11-25'),res(1,'2025-06-18'),req(2,'2025-03-26'),res(2,'2025-03-26'),req(3,'FICTIONAL_PRIVATE_VERSION'),res(3,'2026-07-28'),req(4,undefined),res(4,42),req(5,'2024-11-05'),{jsonrpc:'2.0',id:5,error:{code:-1,message:'FICTIONAL_PRIVATE_ERROR'}},req(6,'2024-10-07'),req(7,'2024-10-07'),req(7,'2025-11-25'),res(7,'2025-11-25'),{jsonrpc:'2.0',method:'initialize',params:{protocolVersion:'2025-11-25'}},res(999,'2025-11-25'),{jsonrpc:'2.0',id:8,method:'tools/call',params:{protocolVersion:'2025-11-25'}},res(8,'2025-11-25')]);
 const e=summarizeInitializeEvidence(c.frames)!;assert.equal(e.retainedRequests,8);assert.equal(e.oneWayRecords,1);assert.equal(e.matchedResults,4);assert.equal(e.rpcErrors,1);assert.equal(e.pending,1);assert.equal(e.ambiguous,2);
 assert.equal(e.offered['2025-11-25'],1);assert.equal(e.returned['2025-06-18'],1);assert.equal(e.offered['2025-03-26'],1);assert.equal(e.returned['2025-03-26'],1);
 assert.equal(e.offered.unrecognized,1);assert.equal(e.returned.unrecognized,1);assert.equal(e.offered.missing,1);assert.equal(e.returned.malformed,1);
 assert.equal(e.sameRecognized,1);assert.equal(e.differentRecognized,1);assert.equal(e.indeterminate,2);
 assert.ok(!JSON.stringify(e).includes('FICTIONAL_PRIVATE'));assert.ok(!JSON.stringify(e).includes('2026-07-28'));
 for(const group of [e.offered,e.returned])assert.equal(Object.values(group).reduce((x,y)=>x+y,0),e.matchedResults);
 assert.deepEqual(Object.keys(e.offered),[...legacyInitializeVersions,'unrecognized','missing','malformed']);
});
test('no initialize or modern version metadata never establishes a version; duplicate or over-limit frames are unavailable',()=>{
 const c=parse([{jsonrpc:'2.0',id:1,method:'server/discover',params:{_meta:{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}}},{jsonrpc:'2.0',id:1,result:{supportedVersions:['2026-07-28']}}]);const e=summarizeInitializeEvidence(c.frames)!;
 assert.equal(e.retainedRequests,0);assert.equal(e.matchedResults,0);assert.equal(e.indeterminate,0);
 assert.equal(summarizeInitializeEvidence([...c.frames,...c.frames]),null);assert.equal(summarizeInitializeEvidence(Array(1001).fill(c.frames[0])),null);
});
test('MCPorter opposing direction and server scopes keep distinct recorded initialize claims',()=>{
 const t='2027-01-01T00:00:00.000Z',row=(server:string,dir:string,rpc:object)=>({...rpc,_meta:{server,dir,ts:t}});
 const raw=[row('FICTIONAL_A','send',req(1,'2025-11-25')),row('FICTIONAL_B','send',req(1,'2025-03-26')),row('FICTIONAL_A','recv',req(1,'2024-11-05')),row('FICTIONAL_A','send',res(1,'2024-11-05')),row('FICTIONAL_A','recv',res(1,'2025-06-18')),row('FICTIONAL_B','recv',res(1,'2025-03-26'))].map(x=>JSON.stringify(x)).join('\n');
 const scopes=normalizeMcporterRecording(raw).scopes;assert.equal(scopes.length,3);
 const evidence=(server:string,initiator:string)=>summarizeInitializeEvidence(parseRecordedScope(scopes.find(s=>s.server===server&&s.initiator===initiator)!).frames)!;
 assert.equal(evidence('server-1','send').differentRecognized,1);assert.equal(evidence('server-1','recv').returned['2024-11-05'],1);assert.equal(evidence('server-2','send').sameRecognized,1);
});
