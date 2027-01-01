import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCaptureTiming,type TimingEvidenceFrame} from '../src/lib/capture-timing-comparison';

const frame=(status:string,durationMs:number|null,response:unknown={},method='tools/call')=>({status,durationMs,response,method});
test('compares only retained tool-call requests, with matched error/result outcomes separate',()=>{
 const rows=[frame('ok',0),frame('error',80),frame('tool error',40),frame('pending',null,null),frame('invalid',null,null),frame('ambiguous',null,null),frame('notification',null,null),frame('ok',999,{},'tools/list')];
 assert.deepEqual(summarizeCaptureTiming(rows,10),{retainedFrames:8,importedFrames:10,toolCalls:6,matched:3,resultRows:1,rpcErrors:1,toolErrors:1,unresolved:3,timed:3,missingTiming:0,p50:40,p95:80});
 assert.deepEqual(rows.map(r=>r.durationMs),[0,80,40,null,null,null,null,999]);
});
test('zero duration is measured, missing/nonfinite/negative values are unavailable only for matched responses',()=>{
 const rows=[frame('ok',0),frame('ok',null),frame('error',-5),frame('tool error',Infinity),frame('ok',50,null),frame('pending',0,null),frame('invalid',999,{})];
 assert.deepEqual(summarizeCaptureTiming(rows,rows.length),{retainedFrames:7,importedFrames:7,toolCalls:7,matched:4,resultRows:2,rpcErrors:1,toolErrors:1,unresolved:3,timed:1,missingTiming:3,p50:0,p95:0});
});
test('empty and surface-only captures never imply measured performance; inconsistent imported counts are unknown',()=>{
 const empty=summarizeCaptureTiming([],0);assert.equal(empty.p50,null);assert.equal(empty.p95,null);assert.equal(empty.toolCalls,0);assert.equal(empty.importedFrames,0);
 for(const imported of [0,-1,1.7,Infinity,1001]){const result=summarizeCaptureTiming([frame('ok',10,{},'tools/list')],imported);assert.equal(result.importedFrames,null);assert.equal(result.timed,0);assert.equal(result.p95,null);}
 const partial=summarizeCaptureTiming([frame('pending',null,null)],1000);assert.equal(partial.retainedFrames,1);assert.equal(partial.importedFrames,1000);assert.equal(partial.unresolved,1);assert.equal(partial.p95,null);
});
test('uses nearest-rank observed samples and retains neither tool names, payloads, nor timestamp values',()=>{
 const rows:TimingEvidenceFrame[]=Array.from({length:20},(_,i)=>({...frame('ok',i*5,{marker:'PRIVATE_FIXTURE_RESULT'}),toolName:'PRIVATE_FIXTURE_TOOL',request:'PRIVATE_FIXTURE_ARGUMENTS',timestamp:'PRIVATE_FIXTURE_TIMESTAMP'}));
 const r=summarizeCaptureTiming(rows,20);assert.equal(r.timed,20);assert.equal(r.p50,45);assert.equal(r.p95,90);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_FIXTURE|rate|improvement|quality/i);
});
