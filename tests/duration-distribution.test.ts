import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCaptureTiming} from '../src/lib/capture-timing-comparison';
import {summarizeDurationDistribution,durationBands} from '../src/lib/duration-distribution';
const frame=(status:string,durationMs:number|null,response:unknown={},method='tools/call')=>({method,status,durationMs,response});
const count=(xs:readonly number[])=>xs.reduce((sum,n)=>sum+n,0);
test('fixed millisecond bands partition exact boundaries and preserve measured zero',()=>{
 const times=[0,.001,9.999,10,49.999,50,99.999,100,249.999,250,999.999,1000,4999.999,5000,100000];
 const result=summarizeDurationDistribution(times.map(t=>frame('ok',t)));
 assert.equal(durationBands.length,8);assert.equal(result.all.timed,15);assert.deepEqual(result.all.bands,[1,2,2,2,2,2,2,2]);
 assert.deepEqual(result.result,result.all);assert.equal(result['rpc-error'].matched,0);
});
test('protocol partitions agree with the existing summary, preserve unavailable and exclude unmatched/list/notification',()=>{
 const frames=[frame('ok',0),frame('ok',null),frame('error',100),frame('error',-1),frame('tool error',500),frame('tool error',Infinity),frame('pending',20,null),frame('ambiguous',40,null),frame('invalid',90,{}),frame('notification',100,null),frame('ok',100,{},'tools/list'),frame('ok',30,null)];
 const dist=summarizeDurationDistribution(frames),summary=summarizeCaptureTiming(frames,20);
 assert.deepEqual([dist.all.matched,dist.all.timed,dist.all.unavailable],[summary.matched,summary.timed,summary.missingTiming]);
 assert.deepEqual([dist.result.matched,dist['rpc-error'].matched,dist['tool-error'].matched],[summary.resultRows,summary.rpcErrors,summary.toolErrors]);
 assert.deepEqual(dist.all.bands,[1,0,0,0,1,1,0,0]);assert.equal(dist.all.unavailable,3);
 assert.deepEqual(dist.result.bands,[1,0,0,0,0,0,0,0]);assert.deepEqual(dist['rpc-error'].bands,[0,0,0,0,1,0,0,0]);assert.deepEqual(dist['tool-error'].bands,[0,0,0,0,0,1,0,0]);
 for(const row of Object.values(dist))assert.equal(count(row.bands)+row.unavailable,row.matched);
});
test('surface-only and all-missing samples are distinguishable from measured zero; no identifying fields escape',()=>{
 const empty=summarizeDurationDistribution([frame('ok',100,{},'tools/list')]);assert.equal(empty.all.matched,0);assert.equal(empty.all.timed,0);
 const fixtures=[{...frame('ok',null,{marker:'SECRET_FIXTURE'}),toolName:'SECRET_IDENTITY',request:'SECRET_ARGUMENT',timestamp:'SECRET_TIME'}];
 const missing=summarizeDurationDistribution(fixtures);assert.equal(missing.all.matched,1);assert.equal(missing.all.timed,0);assert.equal(missing.all.unavailable,1);assert.equal(count(missing.all.bands),0);assert.doesNotMatch(JSON.stringify(missing),/SECRET_|durationMs|timestamp|rate|quality/i);
 const measured=summarizeDurationDistribution([frame('ok',0)]);assert.equal(measured.all.timed,1);assert.equal(measured.all.unavailable,0);assert.equal(measured.all.bands[0],1);
});
test('aggregate partitions remain exact at retained request bound and independent of frame order',()=>{
 const status=['ok','error','tool error','pending','notification','invalid','ambiguous'];
 const rows=Array.from({length:1000},(_,i)=>frame(status[i%status.length],i%5===0?null:(i*317)%10000,i%status.length<3?{}:null));
 const a=summarizeDurationDistribution(rows),b=summarizeDurationDistribution([...rows].reverse()),s=summarizeCaptureTiming(rows,rows.length);
 assert.deepEqual(a,b);assert.equal(a.all.matched,s.matched);assert.equal(a.all.timed,s.timed);assert.equal(a.all.unavailable,s.missingTiming);assert.equal(count(a.all.bands),s.timed);
 for(let i=0;i<durationBands.length;i++)assert.equal(a.all.bands[i],a.result.bands[i]+a['rpc-error'].bands[i]+a['tool-error'].bands[i]);
});
