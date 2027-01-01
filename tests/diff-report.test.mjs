import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,unlink,rmdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {scan,compare} from '../tools/engine.mjs';
import {validateArtifact} from '../tools/artifact.mjs';
import {projectComparisonBrief,renderComparisonBrief} from '../tools/comparison-brief.mjs';
const marker='SYNTHETIC_PRIVATE_COMPARISON_CANARY';
const markup='<img src="https://fixture.invalid/'+marker+'" onerror="globalThis.BAD=true">';
function supplied(){
 const config={mcpServers:{[marker]:{tools:[{name:'read_email_'+marker,scope:marker},{name:'send_message_'+marker,scope:'*'}]},remote:{url:'https://fixture.invalid',headers:{Authorization:'Bearer '+marker}}}};
 const before=scan(config),after=scan({mcpServers:{[marker]:{tools:[{name:'read_email_'+marker,scope:marker}]}}});
 // Imported, user-supplied labels are structurally valid but unauthenticated.
 for(const r of [before,after]){
  r.rulesVersion=marker;r.coverage.analyzed=markup;r.coverage.notAnalyzed=markup;
  for(const finding of r.findings){finding.title=markup;finding.remediation=markup;finding.category=markup;}
  validateArtifact(r);
 }
 return {before,after};
}
test('comparison projects exact retained overlap and severity counts without supplied labels or identities',()=>{
 const {before,after}=supplied(),p=projectComparisonBrief(before,after),d=compare(before,after);
 assert.equal(p.onlyBefore,d.resolved.length);assert.equal(p.onlyAfter,d.new.length);assert.equal(p.both,d.persisted.length);
 assert.equal(p.before.findings,before.findings.length);assert.equal(p.after.findings,after.findings.length);
 assert.equal(p.before.score,before.score);assert.equal(p.after.score,after.score);
 assert.equal(Object.values(p.before.severity).reduce((sum,n)=>sum+n,0),before.findings.length);
 assert.equal(p.before.http.servers,1);assert.equal(p.before.http.headerEntries,1);assert.equal(p.after.http,null);
 const html=renderComparisonBrief(before,after);
 assert.ok(!html.includes(marker)&&!html.includes('fixture.invalid')&&!html.includes(markup));
 for(const f of [...before.findings,...after.findings])assert.ok(!html.includes(f.fingerprint));
 assert.doesNotMatch(html,/<(?:img|script|iframe|link|form)\b/i);
 assert.match(html,/Only-before does not establish remediation/);
 assert.match(html,/Not reported means missing optional evidence, not zero/);
 assert.match(html,/not a risk probability or a measured improvement/);
 assert.equal(renderComparisonBrief(before,after),html);assert.notEqual(renderComparisonBrief(after,before),html);
});
test('truncated and empty artifacts stay incomplete; optional zero counts are distinct from missing evidence',()=>{
 const dense=scan({mcpServers:{fictional:{tools:[...Array.from({length:23},(_,i)=>({name:'read_email_'+i,scope:'mailbox'})),...Array.from({length:23},(_,i)=>({name:'send_message_'+i,scope:'channel'}))]}}});
 assert.equal(dense.coverage.truncated,true);
 const empty=scan({mcpServers:{}}),p=projectComparisonBrief(dense,empty);
 assert.equal(p.onlyBefore,500);assert.equal(p.both,0);assert.equal(p.onlyAfter,0);assert.equal(p.coverageLimited,true);
 assert.match(renderComparisonBrief(dense,empty),/Truncation reported: comparison is incomplete/);
 assert.match(renderComparisonBrief(empty,empty),/No omitted distinct finding reported/);
 const httpEmpty=scan({mcpServers:{fictional:{url:'https://fixture.invalid'}}});
 const legacy=structuredClone(httpEmpty);delete legacy.coverage.httpAuthHints;assert.equal(validateArtifact(legacy),legacy);
 const h=renderComparisonBrief(legacy,httpEmpty);
 assert.match(h,/HTTP servers with headers<\/th><td>Not reported<\/td><td>0<\/td><td>—<\/td>/);
 assert.equal(projectComparisonBrief(httpEmpty,legacy).before.http.headerEntries,0);
});
test('same fingerprint with changed supplied severity is counted as a discrepancy, not inferred remediation',()=>{
 const {before}=supplied(),after=structuredClone(before);
 assert.ok(after.findings.length>0);
 const f=after.findings[0];f.severity=f.severity==='low'?'critical':'low';
 const weights={critical:25,high:15,medium:7,low:2};
 after.score=Math.min(100,after.findings.reduce((sum,x)=>sum+weights[x.severity],0));
 after.scoreMath='min(100, '+after.findings.map(x=>weights[x.severity]).join(' + ')+' ) = '+after.score;
 after.scoreMath=after.scoreMath.replace(' )',')');validateArtifact(after);
 const p=projectComparisonBrief(before,after);
 assert.equal(p.both,before.findings.length);assert.equal(p.severityDiffers,1);
 assert.equal(p.onlyBefore+p.onlyAfter,0);
 assert.match(renderComparisonBrief(before,after),/Review discrepancies in supplied severity labels/);
});
test('CLI validates both bounded artifacts, prints count-only HTML and never overwrites or echoes paths',async()=>{
 const cwd=await mkdtemp(join(tmpdir(),'mcpscope-diff-report-')),files=new Set();
 const before=join(cwd,marker+'-before.json'),after=join(cwd,marker+'-after.json'),out=join(cwd,marker+'-report.html'),bad=join(cwd,marker+'-bad.json'),other=join(cwd,marker+'-other.html');
 const put=async(file,value)=>{await writeFile(file,value);files.add(file)};
 const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8',timeout:10000});
 try{
  const fixture=supplied();await put(before,JSON.stringify(fixture.before));await put(after,JSON.stringify(fixture.after));
  const result=run('diff-report',before,after,out);assert.equal(result.status,0,result.stderr);files.add(out);
  assert.equal(result.stderr,'');assert.ok(!result.stdout.includes(marker));const html=await readFile(out,'utf8');assert.equal(html,renderComparisonBrief(fixture.before,fixture.after));
  const failure=(...args)=>{const r=run('diff-report',...args);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.match(r.stderr,/SCAN_ERROR/);assert.ok(!r.stderr.includes(marker));};
  failure(before,after,out);assert.equal(await readFile(out,'utf8'),html);
  failure(before,after,before);assert.equal(await readFile(before,'utf8'),JSON.stringify(fixture.before));
  await put(bad,JSON.stringify({...fixture.after,rulesVersion:'different'}));failure(before,bad,other);
  await put(bad,JSON.stringify({...fixture.after,score:999}));failure(before,bad,other);
  await put(bad,Buffer.from([0xff,0xfe]));failure(before,bad,other);
  await put(bad,Buffer.alloc(1024*1024+1,0x20));failure(before,bad,other);
  await assert.rejects(stat(other),{code:'ENOENT'});
  failure(before,after);failure(before,after,'--out',other);
  assert.match(run('diff-report','--help').stdout,/count-only printable comparison/);
  assert.equal(run('diff',before,after).status,0);
 }finally{for(const f of files)await unlink(f);await rmdir(cwd);}
});
