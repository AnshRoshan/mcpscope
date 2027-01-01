import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture} from '../src/lib/analysis';
import {summarizeToolMetrics} from '../src/lib/metrics';

const req=(id:number)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture'}});
const notification={jsonrpc:'2.0',method:'tools/call',params:{name:'fixture',arguments:{payload:'one-way fixture only'}}};
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length;
const metrics=(messages:unknown[])=>summarizeToolMetrics(parseCapture(JSON.stringify(messages)).frames);

test('one-way tool-method notifications remain recorded traffic, not unresolved requests',()=>{
  const capture=parseCapture(JSON.stringify([notification]));
  assert.equal(capture.frames[0].status,'notification');
  assert.deepEqual(summarizeToolMetrics(capture.frames),[]);
});

test('mixed notification and request traffic does not inflate unresolved request count or request bytes',()=>{
  const a=req(1),b=req(2);
  const response={jsonrpc:'2.0',id:2,result:{count:1}};
  const [m]=metrics([notification,a,b,response]);
  assert.equal(m.calls,2);
  assert.equal(m.matched,1);
  assert.equal(m.unresolved,1);
  assert.equal(m.meanIn,Math.round((bytes(a)+bytes(b))/2));
  assert.equal(m.meanOut,bytes(response));
  assert.equal(m.timed,0);
});

test('true requests with ambiguous IDs still contribute to unresolved coverage',()=>{
  const [m]=metrics([notification,req(1),req(1),{jsonrpc:'2.0',id:1,result:{}}]);
  assert.equal(m.calls,2);
  assert.equal(m.unresolved,2);
  assert.equal(m.matched,0);
  assert.equal(m.meanOut,null);
});

test('matched error is an observed outcome and nearest-rank latency excludes untimed and negative elapsed records',()=>{
  const base=Date.parse('2027-01-01T00:00:00Z');
  const wrapped=(message:unknown,ms:number)=>({message,timestamp:new Date(base+ms).toISOString()});
  const messages:unknown[]=[notification];
  for(let i=1;i<=20;i++){
    const start=i*100;
    messages.push(wrapped(req(i),start),wrapped(i===20?{jsonrpc:'2.0',id:i,error:{code:-1,message:'fictional'}}:{jsonrpc:'2.0',id:i,result:{ok:true}},start+i));
  }
  messages.push(req(21),{jsonrpc:'2.0',id:21,result:{}},wrapped(req(22),3000),wrapped({jsonrpc:'2.0',id:22,result:{}},2999),req(23));
  const [m]=metrics(messages);
  assert.equal(m.calls,23);
  assert.equal(m.matched,22);
  assert.equal(m.unresolved,1);
  assert.equal(m.errors,1);
  assert.equal(m.timed,20);
  assert.equal(m.p50,10);
  assert.equal(m.p95,19);
});
