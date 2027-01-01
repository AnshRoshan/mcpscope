import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCallEvidence,projectInputEvidence,countCallEvidenceFilters,filterCallEvidence,type CallSchemaEvidence,type CallEvidenceFilter} from '../src/lib/schema-evidence-view';
const frame=(ordinal:number,status='ok')=>({ordinal,status,method:'tools/call'});
const row=(e?:CallSchemaEvidence,status='ok')=>buildCallEvidence([frame(0,status)],[],e?[e]:[])[0];
test('retained calls only: no result issue or protocol success implies conformance',()=>{
 const rows=buildCallEvidence([{ordinal:0,method:'tools/list',status:'ok'},frame(1),frame(2,'error')],[{ordinal:1},{ordinal:1}]);
 assert.deepEqual(rows.map(x=>x.ordinal),[1,2]);assert.equal(rows[0].protocol.title,'Result received');
 assert.equal(rows[0].input.title,'Not reported');assert.equal(rows[0].output.title,'Review note recorded');assert.match(rows[0].output.detail,/2 recorded output review notes/);
 assert.equal(rows[1].output.title,'Not evaluated');assert.equal(row().output.title,'Not reported');
});
test('explicit verdict applies only with observed request-time catalog',()=>{
 assert.equal(row({ordinal:0,catalog:'observed',input:'invalid',output:'valid'}).input.title,'Does not match');
 assert.equal(row({ordinal:0,catalog:'observed',input:'invalid',output:'valid'}).output.title,'Matches observed schema');
 for(const catalog of ['ambiguous','unobserved','unknown'] as const)assert.notEqual(row({ordinal:0,catalog,input:'valid',output:'valid'}).input.title,'Matches observed schema');
 const r=row({ordinal:0,catalog:'observed',input:'valid',output:'valid',crossedBoundary:true});
 assert.equal(r.input.title,'Matches observed schema');assert.equal(r.output.title,'Catalog changed');
 assert.equal(row({ordinal:0,catalog:'observed',output:'valid'},'tool error').output.title,'Not evaluated');
 assert.equal(row({ordinal:0,catalog:'observed',input:'skipped'}).input.title,'Not evaluated');
});
test('conflicting review records are indeterminate and arbitrary source text is never presented',()=>{
 const secret='FICTIONAL_PRIVATE_VALUE';const f={...frame(0),request:{key:secret},toolName:secret,status:secret};
 const n={ordinal:0,message:secret,path:secret};const e={ordinal:0,catalog:'observed',input:'valid',extra:secret} as const;
 const rows=buildCallEvidence([f],[n],[e,e]);assert.equal(rows[0].protocol.title,'Unavailable');
 assert.equal(rows[0].input.title,'Ambiguous evidence');assert.ok(!JSON.stringify(rows).includes(secret));
});

test('bounded worker projection excludes raw values and inconsistent records from trusted verdicts',()=>{
 const f=[frame(0),frame(1),frame(2)],privateText='FICTIONAL_PRIVATE_FIELD_NAME';
 const safe=projectInputEvidence([{ordinal:0,status:'valid',reason:'conforms',issues:[{message:privateText}]},{ordinal:1,status:'skipped',reason:'masked-evidence'},{ordinal:2,status:'invalid',reason:'arguments-shape'}],f);
 const rows=buildCallEvidence(f,[{ordinal:0}],safe);assert.equal(rows[0].input.title,'Matches observed schema');assert.equal(rows[0].output.title,'Review note recorded');
 assert.equal(rows[1].input.title,'Masked evidence');assert.equal(rows[2].input.title,'Invalid argument shape');
 assert.ok(!JSON.stringify(safe).includes(privateText));assert.ok(!JSON.stringify(rows).includes(privateText));
 assert.deepEqual(projectInputEvidence([{ordinal:0,status:'valid',reason:'unobserved'}],f),[]);
 assert.deepEqual(projectInputEvidence([{ordinal:0,status:'valid',reason:'conforms'},{ordinal:0,status:'invalid',reason:'schema-violation'}],f),[]);
 assert.deepEqual(projectInputEvidence([{ordinal:3,status:'valid',reason:'conforms'}],f),[]);
 const missing=projectInputEvidence([{ordinal:0,status:'skipped',reason:'schema-unobserved'}],f);
 assert.equal(buildCallEvidence(f,[],missing)[0].input.title,'No prior definition');assert.equal(buildCallEvidence(f,[],missing)[0].output.title,'Not reported');
});

test('only explicit allowlisted output reason changes the outcome; no translated prose matching',()=>{
 const f=[frame(0)],e:CallSchemaEvidence[]=[{ordinal:0,catalog:'observed',input:'valid'}];
 const prose={ordinal:0,path:'/result',message:'Output validation skipped: catalog changed during the observed call.'};
 assert.equal(buildCallEvidence(f,[{ordinal:0,reason:'catalog-changed'}],e)[0].output.title,'Catalog changed');
 assert.equal(buildCallEvidence(f,[{ordinal:0,reason:'catalog-ambiguous'}],e)[0].output.title,'Ambiguous definition');
 assert.equal(buildCallEvidence(f,[prose],e)[0].output.title,'Review note recorded');
 assert.equal(buildCallEvidence(f,[{ordinal:0,reason:'unrecognized'}],e)[0].output.title,'Review note recorded');
});

test('review coverage counts recorded skips, not inferred passes or duplicate and notification records',()=>{
 const f=[frame(0),frame(1),frame(2),frame(3,'notification'),frame(4)];
 const reviews:CallSchemaEvidence[]=[
  {ordinal:0,catalog:'observed',input:'valid'},
  {ordinal:1,catalog:'unobserved',input:'skipped'},
  {ordinal:2,catalog:'observed',input:'invalid'},
  {ordinal:2,catalog:'observed',input:'valid'},
  {ordinal:3,catalog:'observed',input:'valid'},
 ];
 assert.deepEqual(buildCallEvidence(f,[],reviews).map(r=>r.inputReviewRecorded),[true,true,false,false,false]);
 assert.equal(buildCallEvidence(f,[{ordinal:4}]).filter(r=>r.inputReviewRecorded).length,0);
});

test('1,000 frame and 2,000 notice bounds preserve stable ordinals and do not expose arbitrary validator text',()=>{
 const secret='FICTIONAL_LONG_ERROR_FIELD';
 const f=Array.from({length:1000},(_,i)=>frame(i));
 const notices=Array.from({length:2000},()=>({ordinal:999,message:secret,path:secret}));
 const projected=projectInputEvidence(f.map(({ordinal})=>({ordinal,status:'skipped',reason:'schema-unobserved',issues:[{message:secret}]})),f);
 const rows=buildCallEvidence(f,notices,projected);
 assert.equal(rows.length,1000);
 assert.equal(rows.filter(r=>r.inputReviewRecorded).length,1000);
 assert.equal(rows[998].output.title,'Not reported');
 assert.equal(rows[999].ordinal,999);
 assert.match(rows[999].output.detail,/2000 recorded output review notes/);
 assert.ok(!JSON.stringify(rows).includes(secret));
});
test('evidence filters use typed outcomes, distinguish notes from skips, and retain every call in All',()=>{
 const f=Array.from({length:14},(_,ordinal)=>frame(ordinal,ordinal===3?'error':ordinal===4||ordinal===13?'pending':ordinal===7?'notification':'ok'));
 const privateText='FICTIONAL_VALIDATOR_PRIVATE_VALUE';
 const notices=[{ordinal:0,message:privateText},{ordinal:2,reason:'catalog-changed'},{ordinal:11,reason:'unrecognized',message:'Output validation skipped: catalog changed during the observed call.'}];
 const e:CallSchemaEvidence[]=[
  {ordinal:0,catalog:'observed',input:'invalid'},
  {ordinal:1,catalog:'observed',input:'valid'},
  {ordinal:2,catalog:'observed',input:'valid'},
  {ordinal:3,catalog:'observed',input:'valid'},
  {ordinal:4,catalog:'unobserved',input:'skipped'},
  {ordinal:5,catalog:'observed',input:'valid',output:'valid'},
  {ordinal:6,catalog:'observed',input:'invalid'},{ordinal:6,catalog:'observed',input:'valid'},
  {ordinal:7,catalog:'observed',input:'invalid'},
  {ordinal:8,catalog:'observed',input:'valid',output:'invalid'},
  {ordinal:9,catalog:'unknown',input:'skipped',inputReason:'masked-evidence'},
  {ordinal:10,catalog:'observed',input:'valid',output:'skipped'},
  {ordinal:11,catalog:'observed',input:'valid'},
  {ordinal:12,catalog:'observed',input:'invalid',inputReason:'arguments-shape',output:'valid',crossedBoundary:true},
 ];
 const rows=buildCallEvidence(f,notices,e);
 const visible=(filter:CallEvidenceFilter)=>filterCallEvidence(rows,filter).map(r=>r.ordinal);
 assert.deepEqual(visible('all'),Array.from({length:14},(_,i)=>i));
 assert.deepEqual(visible('input-invalid'),[0,12]);
 assert.deepEqual(visible('output-notes'),[0,2,11]);
 assert.deepEqual(visible('output-unverified'),[0,1,2,6,9,10,11,12]);
 assert.deepEqual(visible('review-skipped'),[2,4,9,10,12]);
 assert.deepEqual(countCallEvidenceFilters(rows),{all:14,'input-invalid':2,'output-notes':3,'output-unverified':8,'review-skipped':5});
 assert.equal(rows[1].output.title,'Not reported');assert.equal(rows[12].output.title,'Catalog changed');
 assert.ok(!JSON.stringify(rows).includes(privateText));
});