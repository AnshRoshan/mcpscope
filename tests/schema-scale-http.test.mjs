import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';

const schema=(minimum=0,width=2)=>({type:'object',properties:Object.fromEntries(Array.from({length:width},(_,i)=>['v'+i,{type:'integer',minimum,maximum:minimum+1000}])),required:Array.from({length:width},(_,i)=>'v'+i),additionalProperties:false});
const vals=(offset,width)=>Object.fromEntries(Array.from({length:width},(_,i)=>['v'+i,offset+i]));
function fixture(calls,tools,width,distinct){
 return [{jsonrpc:'2.0',id:1000,method:'tools/list'},{jsonrpc:'2.0',id:1000,result:{tools:Array.from({length:tools},(_,j)=>({name:'fixture_'+j,inputSchema:schema(distinct?j:0,width),outputSchema:schema(distinct?j:0,width)}))}},...Array.from({length:calls},(_,i)=>{
  const j=i%tools,offset=distinct?j:0,args=vals(offset,width),output=vals(offset,width);
  if(i%5===0)args.v0='PRIVATE_FIXTURE_INPUT';
  if(i%7===0)output.v0='PRIVATE_FIXTURE_OUTPUT';
  return [{jsonrpc:'2.0',id:i,method:'tools/call',params:{name:'fixture_'+j,arguments:args}},{jsonrpc:'2.0',id:i,result:{structuredContent:output}}];
 }).flat()];
}
async function withServer(options,action){
 const server=await start(0,options),base='http://127.0.0.1:'+server.address().port;
 const post=async rows=>{
  const text=JSON.stringify(rows);assert.ok(Buffer.byteLength(text)<1024*1024);
  const r=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional schema scale',text})});
  const body=await r.text();assert.ok(Buffer.byteLength(body)<8*1024*1024);
  return {status:r.status,value:JSON.parse(body)};
 };
 try{await action(post);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
function assertReviews(cap,calls){
 assert.equal(cap.frames.length,calls+1);assert.equal(cap.inputReviews.length,calls);
 assert.ok(cap.frames.every(f=>f.status==='ok'));
 const invalid=Math.floor((calls-1)/5)+1,output=Math.floor((calls-1)/7)+1;
 assert.equal(cap.inputReviews.filter(x=>x.status==='invalid').length,invalid);
 assert.equal(cap.inputReviews.filter(x=>x.status==='valid').length,calls-invalid);
 assert.equal(cap.resultIssues.length,output);
 assert.ok(cap.resultIssues.every(x=>x.reason===undefined));
 assert.doesNotMatch(JSON.stringify(cap.inputReviews),/PRIVATE_FIXTURE_INPUT|PRIVATE_FIXTURE_OUTPUT/);
 assert.doesNotMatch(JSON.stringify(cap.resultIssues),/PRIVATE_FIXTURE_INPUT|PRIVATE_FIXTURE_OUTPUT/);
}
test('actual bounded worker checks 1,000 records with 499 separate equal-shape tools and distinct reusable constraints',async()=>{
 await withServer({},async post=>{
  const equal=fixture(499,499,1,false);assert.equal(equal.length,1000);
  const first=await post(equal);assert.equal(first.status,200);assertReviews(first.value,499);
  const distinct=fixture(499,50,4,true);assert.equal(distinct.length,1000);
  const second=await post(distinct);assert.equal(second.status,200);assertReviews(second.value,499);
  // Separate worker invocations cannot borrow a previous schema registration.
  const third=await post([{tools:[{name:'fixture',inputSchema:{$ref:'https://fictional.invalid/not-supplied'},outputSchema:{$ref:'https://fictional.invalid/not-supplied'}}]},{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture'}},{jsonrpc:'2.0',id:1,result:{structuredContent:{}}}]);
  assert.equal(third.status,200);assert.equal(third.value.inputReviews[0].reason,'schema-invalid');assert.match(third.value.resultIssues[0].message,/validation skipped/);
 });
});
test('async output evidence is explicitly skipped, then a normal review succeeds',async()=>{
 await withServer({},async post=>{
  const rows=[{tools:[{name:'fixture',inputSchema:{type:'object'},outputSchema:{$async:true,type:'object',required:['value']}}]},{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture'}},{jsonrpc:'2.0',id:1,result:{structuredContent:{}}}];
  const first=await post(rows);assert.equal(first.status,200);assert.equal(first.value.frames[0].status,'ok');assert.equal(first.value.resultIssues.length,1);assert.match(first.value.resultIssues[0].message,/validation skipped/);assert.ok(!Object.hasOwn(first.value.resultIssues[0],'reason'));
  const second=await post(fixture(1,1,1,false));assert.equal(second.status,200);assertReviews(second.value,1);
 });
});
test('very short worker deadline rejects bounded schema work and releases the review slot',async()=>{
 await withServer({workerTimeoutMs:1},async post=>{
  for(let i=0;i<2;i++){const response=await post(fixture(499,499,1,true));assert.equal(response.status,504);assert.deepEqual(Object.keys(response.value),['error']);assert.match(response.value.error,/processing time limit/);assert.doesNotMatch(response.value.error,/PRIVATE_FIXTURE/);}
 });
});
