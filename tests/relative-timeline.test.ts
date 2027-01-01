import {test} from 'node:test';
import assert from 'node:assert/strict';
import {explicitOffsetMillis} from '../src/lib/recorded-timestamp';
import {buildRelativeTimeline} from '../src/lib/relative-timeline';
import {parseCapture} from '../src/lib/analysis';

const date=Date.UTC(2027,0,1);
const t=(ms:number)=>new Date(date+ms).toISOString();
const row=(ordinal:number,start:number,durationMs:number|null,status='ok',verified=true)=>({ordinal,timestamp:t(start),durationMs,status,response:status==='pending'||status==='notification'?null:{},...(verified?{relativeTimingObserved:true as const}:{})});
test('strict offset parser rejects Date.parse ambiguities, invalid calendar and unknown offset',()=>{
 assert.equal(explicitOffsetMillis('2027-01-01T05:30:00+05:30'),date);
 assert.equal(explicitOffsetMillis('2027-01-01T00:00:00.123456Z'),date+123);
 assert.equal(explicitOffsetMillis('2024-02-29T00:00:00Z'),Date.UTC(2024,1,29));
 for(const value of ['2027-02-29T00:00:00Z','2027-02-30T00:00:00Z','2027-01-01','2027-01-01T00:00:00','2027-01-01T24:00:00Z','2027-01-01T00:00:60Z','2027-01-01T00:00:00-00:00','2027-01-01T00:00:00+24:00','2027-01-01T00:00:00+01:60',null,0])assert.equal(explicitOffsetMillis(value),null,String(value));
});
test('relative intervals use positive intersection only, shared boundary and measured zero never overlap',()=>{
 const frames=[row(0,0,100),row(1,20,30,'error'),row(2,50,10),row(3,100,100,'tool error'),row(4,30,0),row(5,10,null,'pending'),row(6,40,20,'ok',false),{...row(7,0,20),timestamp:'2027-02-30T00:00:00Z'},row(8,40,null,'notification')];
 const result=buildRelativeTimeline(frames);
 assert.deepEqual([result.requestRows,result.notifications,result.timed,result.unavailable,result.spanMs],[8,1,5,3,200]);
 assert.deepEqual(result.rows.map(r=>[r.ordinal,r.interval?.startMs,r.interval?.endMs,r.interval?.overlaps]),[[0,0,100,2],[1,20,50,1],[4,30,30,0],[2,50,60,1],[3,100,200,0],[5,undefined,undefined,undefined],[6,undefined,undefined,undefined],[7,undefined,undefined,undefined]]);
 assert.doesNotMatch(JSON.stringify(result),/2027-|timestamp|PRIVATE_PAYLOAD|response/);
});
test('only verified matched response intervals enter the timeline; filtering recalculates the relative origin',()=>{
 const frames=[row(0,100,12),row(1,104,5),{...row(2,101,90),response:null},row(3,104,20,'invalid'),row(4,110,5,'ambiguous'),row(5,200,-1),row(6,201,5,'tool error',false)];
 const a=buildRelativeTimeline(frames);
 assert.equal(a.timed,2);assert.deepEqual(a.rows.slice(0,2).map(r=>r.interval?.overlaps),[1,1]);
 const b=buildRelativeTimeline([frames[1]]);assert.deepEqual(b.rows[0].interval,{startMs:0,endMs:5,durationMs:5,overlaps:0});
 const none=buildRelativeTimeline(frames.slice(2));assert.equal(none.spanMs,null);assert.equal(none.timed,0);assert.ok(none.rows.every(r=>r.interval===null));
});
test('positive overlap counts include every eligible row, independent of page order at retained frame bound',()=>{
 const frames=Array.from({length:1000},(_,i)=>row(i,0,100));const result=buildRelativeTimeline([...frames].reverse());
 assert.equal(result.timed,1000);assert.equal(result.spanMs,100);assert.ok(result.rows.every((r,i)=>r.ordinal===i&&r.interval?.overlaps===999));
});
test('actual generic parser preserves legacy measured duration but flags only strict endpoint pairs',()=>{
 const req=(id:number)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture'}}),res=(id:number)=>({jsonrpc:'2.0',id,result:{}});
 const wrapped=(message:unknown,timestamp:string)=>({message,timestamp});
 const rows=[wrapped(req(1),t(0)),wrapped(res(1),t(20)),wrapped(req(2),'2027-01-01T00:00:00'),wrapped(res(2),'2027-01-01T00:00:00.050'),wrapped(req(3),'2027-02-30T00:00:00Z'),wrapped(res(3),'2027-02-30T00:00:00.100Z'),wrapped(req(4),t(100)),wrapped(res(4),t(90))];
 const cap=parseCapture(rows.map(x=>JSON.stringify(x)).join('\n'));
 assert.deepEqual(cap.frames.map(f=>f.relativeTimingObserved),[true,undefined,undefined,undefined]);
 assert.deepEqual(cap.frames.map(f=>f.durationMs),[20,50,100,null]);
 assert.equal(buildRelativeTimeline(cap.frames).timed,1);
});
