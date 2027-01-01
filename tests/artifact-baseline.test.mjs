import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scan,VERSION} from '../tools/engine.mjs';
import {validateArtifact,projectBaseline} from '../tools/artifact.mjs';

const generated=()=>JSON.parse(JSON.stringify(scan({mcpServers:{fictional:{env:{DEMO_TOKEN:'SYNTHETIC_VALUE'},tools:[{name:'read_email'},{name:'send_message'}]},selection:{tools:['read_fixture']}}})));

test('shared artifact validator preserves complete generated reports and verifies synthetic credential references',()=>{
 const report=generated();
 assert.ok(report.findings.some(f=>f.ruleId==='credential-egress'));
 assert.ok(report.coverage.toolSelection);
 assert.equal(validateArtifact(report),report,'legacy CLI retains the original validated artifact');
 assert.deepEqual(projectBaseline(report),{schemaVersion:1,rulesVersion:VERSION,score:report.score,fingerprints:report.findings.map(f=>f.fingerprint),truncated:report.coverage.truncated});
});

test('baseline projection retains a fresh exact allowlist and never raw/freeform imported content',()=>{
 const marker='SYNTHETIC_UNRETAINED_INPUT';
 const report=generated();
 report.extra={arbitrary:marker};report.coverage.extra=marker;
 report.coverage.analyzed=marker;report.coverage.notAnalyzed=marker;
 report.triples[0].resource=marker;
 report.findings[0].title=marker;report.findings[0].remediation=marker;
 report.findings[0].extra=marker;
 const baseline=projectBaseline(report);
 assert.deepEqual(Object.keys(baseline).sort(),['fingerprints','rulesVersion','schemaVersion','score','truncated']);
 assert.ok(!JSON.stringify(baseline).includes(marker));
 report.findings[0].fingerprint='1'.repeat(16);
 assert.ok(!baseline.fingerprints.includes('1'.repeat(16)));
 baseline.fingerprints.push('2'.repeat(16));
 assert.ok(!report.findings.some(f=>f.fingerprint==='2'.repeat(16)));
});

test('old same-rule optional fields remain compatible; other rules and schemas refuse baseline import',()=>{
 const old=generated();delete old.coverage.toolSelection;
 assert.equal(projectBaseline(old).rulesVersion,VERSION);
 const future={...old,rulesVersion:'99.0.0'};
 assert.equal(validateArtifact(future),future,'legacy CLI structural validation remains version-agnostic for rule strings');
 assert.throws(()=>projectBaseline(future),{message:'Incompatible report versions'});
 assert.throws(()=>projectBaseline({...old,schemaVersion:2}),{message:'Invalid artifact'});
});

test('baseline import cannot bypass existing structural artifact checks',()=>{
 const cases=[
  report=>{report.findings[0].fingerprint='invalid';},
  report=>{report.findings.push(report.findings[0]);},
  report=>{report.findings[0].steps=['0'.repeat(16)];report.findings[0].scoreParts.reach=1;},
  report=>{report.score=101;},
  report=>{report.scoreMath='fake';},
  report=>{report.coverage.truncated=true;},
  report=>{report.coverage.toolSelection.namedEntries=201;},
  report=>{report.findings.find(f=>f.ruleId==='credential-egress').steps[0]='0'.repeat(16);},
 ];
 for(const change of cases){
  const report=generated();change(report);
  assert.throws(()=>validateArtifact(report),{message:'Invalid artifact'});
  assert.throws(()=>projectBaseline(report),{message:'Invalid artifact'});
 }
 for(const bad of [null,[],{}, {capture:{frames:[]}},'not an artifact']){
  assert.throws(()=>projectBaseline(bad),{message:'Invalid artifact'});
 }
});

test('empty and truncated valid reports retain distinct evidence states',()=>{
 assert.deepEqual(projectBaseline(scan({mcpServers:{}})),{schemaVersion:1,rulesVersion:VERSION,score:0,fingerprints:[],truncated:false});
 const tools=Array.from({length:50},(_,i)=>({name:'read_email_'+i})).concat(Array.from({length:20},(_,i)=>({name:'send_message_'+i})));
 const report=scan({mcpServers:{dense_fixture:{tools}}});
 assert.equal(report.findings.length,500);
 const baseline=projectBaseline(report);
 assert.equal(baseline.truncated,true);
 assert.equal(baseline.fingerprints.length,500);
});
test('same fictional configuration under old query masking must not be compared as real drift',async()=>{
 const {readFile}=await import('node:fs/promises'),{compare}=await import('../tools/engine.mjs');
 // Exact artifact produced with source commit 90634af, before query masking change.
 const old=JSON.parse(await readFile(new URL('./fixtures/static-review-v1.0.0-query.json',import.meta.url),'utf8'));
 const current=scan({mcpServers:{fictional:{tools:[{name:'read_email',scope:'https://fixture.invalid/path?access_token=FICTIONAL_NOT_A_REAL_TOKEN'},{name:'send_message',scope:'local'}]}}});
 assert.equal(old.rulesVersion,'1.0.0');assert.equal(current.rulesVersion,'1.0.1');
 assert.equal(old.score,15);assert.equal(current.score,old.score);
 assert.equal(old.findings[0].fingerprint,'44d35899b6280d0b');assert.equal(current.findings[0].fingerprint,'2182933b667ac1cb');
 assert.equal(validateArtifact(old),old);assert.throws(()=>projectBaseline(old),/Incompatible report versions/);
 assert.throws(()=>compare(old,current),/Incompatible report versions/);
 assert.throws(()=>compare(current,old),/Incompatible report versions/);
 assert.deepEqual(compare(old,old).persisted,[old.findings[0].fingerprint]);
 assert.doesNotMatch(JSON.stringify(current),/FICTIONAL_NOT_A_REAL_TOKEN/);
 assert.equal(projectBaseline(current).rulesVersion,VERSION);
});
