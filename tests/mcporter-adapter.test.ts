import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMcporterRecording as normalize} from '../src/lib/mcporter';
import {parseCapture} from '../src/lib/analysis';
const start='2026-05-16T12:00:00.000Z',finish='2026-05-16T12:00:00.100Z';
const mk=(server:string,dir:string,message:object,ts=start)=>({...message,_meta:{dir,server,ts}});
const req=(id:string|number,method='tools/list')=>({jsonrpc:'2.0',id,method});
const res=(id:string|number)=>({jsonrpc:'2.0',id,result:{tools:[]}});
const parse=(...rows:unknown[])=>normalize(rows.map(row=>JSON.stringify(row)).join('\n'));
test('interleaved servers, opposing requestors and typed IDs have independent opaque keys',()=>{
  const out=parse(mk('A','send',req(1)),mk('B','send',req(1)),mk('A','recv',req(1)),mk('A','send',req('1')),mk('B','recv',res(1),finish),mk('A','send',res(1),finish),mk('A','recv',res('1'),finish),mk('A','recv',res(1),finish));
  assert.equal(out.sessionContinuity,'unknown');assert.equal(out.scopes.length,3);
  const [a,b,reverse]=out.scopes;
  assert.deepEqual([a.server,b.server,reverse.server],['server-1','server-2','server-1']);
  assert.deepEqual([a.initiator,b.initiator,reverse.initiator],['send','send','recv']);
  const [numeric,stringId,stringResponse,numericResponse]=a.records;
  assert.equal(numeric.correlation?.key,numericResponse.correlation?.key);assert.equal(stringId.correlation?.key,stringResponse.correlation?.key);
  assert.notEqual(numeric.correlation?.key,stringId.correlation?.key);
  assert.equal(numeric.correlation?.idType,'number');assert.equal(stringId.correlation?.idType,'string');
  assert.equal((numeric.message as {id:unknown}).id,1);assert.equal((stringId.message as {id:unknown}).id,'1');
  for(const scope of [b,reverse]){assert.equal(scope.records[0].correlation?.key,scope.records[1].correlation?.key);assert.notEqual(scope.records[0].correlation?.key,numeric.correlation?.key);}
  assert.notEqual(b.records[0].correlation?.key,reverse.records[0].correlation?.key);
  assert.equal(Date.parse(numericResponse.timestamp)-Date.parse(numeric.timestamp),100);
  assert.deepEqual(a.records.map(r=>r.line),[1,4,7,8]);
});
test('wrong server/direction never borrows a correlation key, notifications are unpaired',()=>{
  const out=parse(mk('A','send',req(1)),mk('A','send',res(1)),mk('B','recv',res(1)),mk('A','recv',{jsonrpc:'2.0',method:'notifications/message'}));
  const [send,recv,other]=out.scopes;
  assert.equal(send.records.length,1);assert.equal(recv.records.length,2);assert.equal(other.records.length,1);
  assert.notEqual(send.records[0].correlation?.key,recv.records[0].correlation?.key);assert.notEqual(send.records[0].correlation?.key,other.records[0].correlation?.key);
  const notification=recv.records[1];assert.equal(notification.kind,'notification');assert.equal(notification.correlation,null);
});
test('lifecycle only provides diagnostics, repeated keys remain repeated across lifecycle',()=>{
  const out=parse(mk('A','lifecycle',{event:'start',unreviewed:'PRIVATE_LIFECYCLE_PAYLOAD'}),mk('A','send',req(1)),mk('A','lifecycle',{event:'close'}),mk('A','lifecycle',{event:'start'}),mk('A','send',req(1)),mk('A','recv',res(1)));
  assert.equal(out.sessionContinuity,'unknown');assert.equal(out.lifecycle.length,3);assert.equal(out.scopes.length,1);
  assert.deepEqual(out.lifecycle.map(r=>r.line),[1,3,4]);assert.ok(!JSON.stringify(out).includes('PRIVATE_LIFECYCLE_PAYLOAD'));
  assert.equal(new Set(out.scopes[0].records.map(r=>r.correlation?.key)).size,1);assert.deepEqual(out.scopes[0].records.map(r=>r.kind),['request','request','response']);
  assert.deepEqual(parse(mk('A','lifecycle',{event:'close'})).scopes,[]);
});
test('distinct raw server and id labels that mask alike do not collapse; recorder metadata is not retained',()=>{
  const one='sk-SYNTHETICTOKEN_AAAA',two='sk-SYNTHETICTOKEN_BBBB';
  const out=parse({...mk(one,'send',{...req(one),params:{authorization:'Bearer syntheticlongkey_123',_meta:{fixture:'retained'}}}),_meta:{dir:'send',server:one,ts:start,extra:'PRIVATE_RECORDER_DETAIL'}},mk(one,'send',req(two)),mk(two,'send',req(one)),mk(one,'recv',res(one)),mk(one,'recv',res(two)));
  assert.equal(out.scopes.length,2);const [first,second]=out.scopes;
  assert.notEqual(first.records[0].correlation?.key,first.records[1].correlation?.key);assert.notEqual(first.records[0].correlation?.key,second.records[0].correlation?.key);
  assert.equal(first.records[0].correlation?.key,first.records[2].correlation?.key);assert.equal(first.records[1].correlation?.key,first.records[3].correlation?.key);
  const serialized=JSON.stringify(out);for(const forbidden of [one,two,'syntheticlongkey_123','PRIVATE_RECORDER_DETAIL'])assert.ok(!serialized.includes(forbidden));
  const message=first.records[0].message as Record<string,unknown>;assert.equal(message.id,'[REDACTED]');assert.ok(!Object.hasOwn(message,'_meta'));assert.deepEqual((message.params as Record<string,unknown>)._meta,{fixture:'retained'});
});
test('strict recorder mode rejects malformed/mixed evidence without echoing input',()=>{
  const bad=[req(1),{...req(1),_meta:null},mk('A','unknown',req(1)),mk('','send',req(1)),mk('A','send',req(1),'not a timestamp'),mk('A','send',req(1),'2026-02-31T12:00:00.000Z'),mk('A','send',{...req(1),id:null}),mk('A','send',{...req(1),id:Number.MAX_SAFE_INTEGER+1}),mk('A','send',{...req(1),result:{}}),mk('A','recv',{jsonrpc:'2.0',id:1}),mk('A','recv',{...res(1),error:{code:0,message:'bad'}}),mk('A','recv',{jsonrpc:'2.0',id:1,error:{code:0.5,message:'bad'}})];
  for(const malformed of bad)assert.throws(()=>parse(mk('A','send',req(1)),malformed),/MCPorter line 2:/);
  assert.throws(()=>normalize('{"secret":"PRIVATE_FIXTURE_UNCLOSED'),e=>e instanceof Error&&/invalid JSON/.test(e.message)&&!e.message.includes('PRIVATE_FIXTURE'));
  assert.throws(()=>normalize(' \n'),/no observations/);
});
test('bounded line, byte, depth, child and accumulated budgets reject oversized input',()=>{
  assert.throws(()=>normalize('x'.repeat(1_048_577)),/1 MiB/);
  assert.throws(()=>parse(...Array(1001).fill(mk('A','send',req(1)))),/1,000 lines/);
  let nested:unknown={};for(let i=0;i<35;i++)nested={nested};assert.throws(()=>parse(mk('A','send',{...req(1),params:nested as object})),/structure exceeds/);
  assert.throws(()=>parse(mk('A','send',{...req(1),params:Array(2001).fill(0)})),/too many child fields/);
  assert.throws(()=>parse(...Array(51).fill(mk('A','send',{...req(1),params:Array(1000).fill(0)}))),/structure exceeds/);
});
test('legacy format remains separate and valid recorder IDs/errors/notification/timestamps remain intact',()=>{
  assert.equal(parseCapture(JSON.stringify([{...req(0)},{...res(0)}])).frames[0].status,'ok');
  const out=normalize([mk('A','send',req(0),'2026-05-16T17:30:00+05:30'),mk('A','recv',{jsonrpc:'2.0',id:0,error:{code:-32603,message:'fixture error'}},finish),mk('A','send',req('')),mk('A','recv',res(''))].map(x=>JSON.stringify(x)).join('\r\n')+'\r\n');
  assert.equal(out.scopes.length,1);const [zero,error,empty,emptyResponse]=out.scopes[0].records;
  assert.equal(zero.correlation?.idType,'number');assert.equal(empty.correlation?.idType,'string');assert.equal(zero.correlation?.key,error.correlation?.key);assert.equal(empty.correlation?.key,emptyResponse.correlation?.key);
  assert.equal((error.message as {error:{code:number}}).error.code,-32603);assert.equal(Date.parse(error.timestamp)-Date.parse(zero.timestamp),100);
});
