import {describe,test} from 'node:test';
import assert from 'node:assert/strict';
import {defaultTrafficFacets as base,minMillis,trafficChoices,trafficFacetCount,trafficView} from '../src/lib/traffic-view';

const frame=(ordinal:number,toolName:string,status:string,durationMs:number|null,method='tools/call')=>({id:String(ordinal),data:{ordinal,toolName,status,durationMs,method,rpcId:'r:'+ordinal}});
const rows=[frame(0,'Read','ok',40),frame(1,'read','error',0),frame(2,'','notification',null,'notifications/test'),frame(3,'Read','tool error',40),frame(4,'[REDACTED]','pending',null),frame(5,'x-[REDACTED]','pending',null)];
const ord=(r:typeof rows)=>r.map(f=>f.data.ordinal);
describe('local traffic view',()=>{
 test('preserves existing substring search across metadata, never searches raw envelopes',()=>{
   assert.deepEqual(ord(trafficView(rows,'method:tools/call tool:read status:error',base)),[1,3]);
   assert.deepEqual(ord(trafficView(rows,'id:r:3',base)),[3]);
   assert.deepEqual(trafficView([{...rows[0],data:{...rows[0].data,request:{secret:'do-not-find'}}}],'do-not-find',base),[]);
 });
 test('exact facets distinguish status and case; masked targets never imply one tool identity',()=>{
   assert.deepEqual(ord(trafficView(rows,'',{...base,status:'error'})),[1]);
   assert.deepEqual(ord(trafficView(rows,'',{...base,tool:'named:Read'})),[0,3]);
   assert.deepEqual(ord(trafficView(rows,'',{...base,tool:'masked'})),[4,5]);
   assert.deepEqual(ord(trafficView(rows,'',{...base,tool:'unnamed'})),[2]);
   assert.deepEqual(trafficChoices(rows).tools,[['masked','Masked name (identity unknown)'],['named:Read','Read'],['named:read','read'],['unnamed','No tool / target']]);
 });
 test('null timing differs from measured zero and ties follow original ordinal',()=>{
   const order=[...rows].reverse();
   assert.deepEqual(ord(trafficView(order,'',{...base,order:'slowest'})),[0,3,1,2,4,5]);
   assert.deepEqual(ord(trafficView(order,'',{...base,order:'fastest'})),[1,0,3,2,4,5]);
   assert.deepEqual(ord(trafficView(order,'',{...base,timing:'missing'})),[2,4,5]);
   assert.deepEqual(ord(trafficView(order,'',{...base,timing:'observed'})),[0,1,3]);
   assert.deepEqual(ord(trafficView(order,'',{...base,timing:'minimum',minimum:'0'})),[0,1,3]);
   assert.deepEqual(ord(order),[5,4,3,2,1,0]);
 });
 test('strict finite minimums permit decimal zero and reject malformed inputs, negatives and infinity',()=>{
   for(const bad of ['','-1','1e3','Infinity','NaN','3 ms','4.1234','1000000000001']){
     assert.equal(minMillis(bad),null);assert.equal((trafficView(rows,'',{...base,timing:'minimum',minimum:bad})).length,0);
   }
   assert.equal(minMillis('0.000'),0);assert.equal(minMillis('1000000000000'),1e12);
   assert.deepEqual(ord(trafficView(rows,'',{...base,timing:'minimum',minimum:'40.001'})),[]);
   assert.deepEqual(ord(trafficView(rows,'',{...base,timing:'minimum',minimum:'40.000'})),[0,3]);
   assert.equal(trafficFacetCount({...base,minimum:'40'}),0);assert.equal(trafficFacetCount({...base,status:'error',tool:'named:read',timing:'minimum',order:'slowest'}),4);
 });
});
