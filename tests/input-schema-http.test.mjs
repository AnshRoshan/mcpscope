import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';

const list=id=>({jsonrpc:'2.0',id,method:'tools/list'});
const call=(id,args,name='read_note')=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,...(args===undefined?{}:{arguments:args})}});
const result=(id,result)=>({jsonrpc:'2.0',id,result});
const reply=(id,value)=>result(id,{structuredContent:{value}});
const err=id=>({jsonrpc:'2.0',id,error:{code:-32603,message:'Fictional error'}});
const schema=(type='integer')=>({type:'object',properties:{count:{type}},required:['count'],additionalProperties:false});
const tool=(type='integer',name='read_note')=>({name,inputSchema:schema(type),outputSchema:{type:'object',properties:{value:{type:'integer'}},required:['value']}});
const cat=(id,...tools)=>result(id,{tools});
const changed={jsonrpc:'2.0',method:'notifications/tools/list_changed'};
const ts='2027-01-01T00:00:00.000Z';
const row=(server,dir,rpc)=>({...rpc,_meta:{server,dir,ts}});
const reviewShape=c=>c.inputReviews.map(r=>[r.ordinal,r.status,r.reason]);
function checkRows(cap){
 assert.equal(cap.inputReviews.length,cap.frames.filter(f=>f.method==='tools/call'&&f.status!=='notification').length);
 for(const review of cap.inputReviews){
  assert.deepEqual(Object.keys(review).sort(),['issues','ordinal','reason','status']);
  assert.equal(review.issues.length,review.status==='valid'?0:1);
  for(const issue of review.issues){assert.deepEqual(Object.keys(issue).sort(),['message','path','rule']);assert.equal(issue.path,'/params/arguments');}
 }
 assert.doesNotMatch(JSON.stringify(cap.inputReviews),/SYNTHETIC|PRIVATE|\[REDACTED|count|historical/);
 assert.ok(!Object.hasOwn(cap,'schemaEvidence'));
}
test('worker reviews one bounded input row per retained request independently of reply and output result',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const post=async(body)=>{const res=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(res.status,200);return res.json();};
  const maskedName='sk-SYNTHETIC_PRIVATE_TOOL_123456';
  const input=[
   call(1,{count:1}),reply(1,1),list(2),cat(2,tool(),tool('integer',maskedName)),
   call(3,{count:'PRIVATE_WRONG'}),reply(3,1),
   call(4,{count:1}),reply(4,'bad-output'),
   call(5,{count:2}),err(5),
   call(6,{}),
   call(7,{count:'sk-SYNTHETIC_PRIVATE_ARG_123456'}),reply(7,1),
   call(8,{count:2},maskedName),reply(8,1),
   call(9,{count:1}),changed,reply(9,1),
   call(10,{count:1}),reply(10,1),
   list(11),cat(11,tool('string')),
   call(12,{count:'string now'}),reply(12,1),
   {jsonrpc:'2.0',method:'tools/call',params:{name:'read_note',arguments:{count:'notification'}}}
  ];
  const cap=await post({name:'Fictional input evidence',text:JSON.stringify(input)});checkRows(cap);
  assert.deepEqual(reviewShape(cap),[[0,'skipped','schema-unobserved'],[2,'invalid','schema-violation'],[3,'valid','conforms'],[4,'valid','conforms'],[5,'invalid','schema-violation'],[6,'skipped','masked-evidence'],[7,'skipped','masked-evidence'],[8,'valid','conforms'],[10,'skipped','schema-unobserved'],[12,'valid','conforms']]);
  assert.equal(cap.frames[2].status,'ok');assert.equal(cap.frames[4].status,'error');assert.equal(cap.frames[5].status,'pending');assert.equal(cap.frames[13].status,'notification');
  assert.ok(cap.resultIssues.some(x=>x.ordinal===3&&/must be integer/.test(x.message)));
  assert.ok(cap.resultIssues.some(x=>x.ordinal===8&&/catalog changed during/.test(x.message)));assert.equal(cap.resultIssues.find(x=>x.ordinal===8).reason,'catalog-changed');
  assert.ok(!cap.resultIssues.some(x=>x.ordinal===2));
  assert.equal(cap.inputReviews.find(x=>x.ordinal===2).issues[0].rule,'INPUT-SCHEMA-type');
  // Distinct prior definitions are ambiguous; absent eligible schema stays skipped.
  const ambiguity=await post({name:'Fictional ambiguity',text:JSON.stringify([list(1),cat(1,tool()),list(2),cat(2,tool('string'),{name:'missing'}),call(3,{count:1}),reply(3,1),call(4,{},'missing'),reply(4,1)])});
  checkRows(ambiguity);assert.deepEqual(reviewShape(ambiguity),[[2,'skipped','schema-ambiguous'],[3,'skipped','schema-absent']]);assert.equal(ambiguity.resultIssues.find(x=>x.ordinal===2).reason,'catalog-ambiguous');
  // Same IDs and same-named tools remain separate in opaque scopes.
  const recording=[
   row('SYNTHETIC_A','send',list(1)),row('SYNTHETIC_A','recv',cat(1,tool())),
   row('SYNTHETIC_B','send',list(1)),row('SYNTHETIC_B','recv',cat(1,tool('string'))),
   row('SYNTHETIC_A','recv',list(1)),row('SYNTHETIC_A','send',cat(1,tool('string'))),
   row('SYNTHETIC_A','send',call(2,{count:1})),row('SYNTHETIC_A','recv',changed),row('SYNTHETIC_A','recv',reply(2,1)),
   row('SYNTHETIC_A','send',call(3,{count:1})),row('SYNTHETIC_A','recv',reply(3,1)),
   row('SYNTHETIC_B','send',call(2,{count:1})),row('SYNTHETIC_B','recv',reply(2,1)),
   row('SYNTHETIC_A','recv',call(2,{count:'correct'})),row('SYNTHETIC_A','send',reply(2,1))
  ].map(r=>JSON.stringify(r)).join('\n');
  const scoped=await post({format:'mcporter',name:'Fictional scoped input',text:recording});
  const scopes=Object.fromEntries(scoped.captures.map(c=>[c.provenance.server+'/'+c.provenance.initiator,c]));
  for(const scope of scoped.captures)checkRows(scope);
  assert.deepEqual(reviewShape(scopes['server-1/send']),[[1,'valid','conforms'],[2,'skipped','schema-unobserved']]);
  assert.deepEqual(reviewShape(scopes['server-2/send']),[[1,'invalid','schema-violation']]);
  assert.deepEqual(reviewShape(scopes['server-1/recv']),[[2,'valid','conforms']]);
  assert.ok(scopes['server-1/send'].resultIssues.some(x=>x.ordinal===1&&/catalog changed during/.test(x.message)));
  assert.doesNotMatch(JSON.stringify(scoped),/SYNTHETIC_A|SYNTHETIC_B|catalogChangeObservations|schemaEvidence/);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('request review remains bounded to one safe issue per retained call under the message cap',async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 try{
  const calls=Array.from({length:1000},(_,id)=>call(id,{count:1}));
  const response=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional max calls',text:JSON.stringify(calls)})});
  const text=await response.text();assert.equal(response.status,200);
  assert.ok(Buffer.byteLength(text)<8*1024*1024);
  const cap=JSON.parse(text);assert.equal(cap.inputReviews.length,1000);
  assert.ok(cap.inputReviews.every(r=>r.status==='skipped'&&r.reason==='schema-unobserved'&&r.issues.length===1));
  checkRows(cap);assert.equal(cap.frames.filter(f=>f.status==='pending').length,1000);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
