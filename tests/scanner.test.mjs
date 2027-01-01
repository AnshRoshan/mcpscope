import test from 'node:test';
import assert from 'node:assert/strict';
import { scan, compare } from '../tools/engine.mjs';

test('declared path is explained and secrets never serialized', () => {
 const input = { mcpServers: { support: { command:'node', env:{ GITHUB_TOKEN:'canary-secret-value' }, tools:[{name:'read_email'},{name:'post_message'}] } } };
 const report = scan(input);
 assert.ok(report.findings.some(f=>f.ruleId==='injection-write'));
 assert.ok(!JSON.stringify(report).includes('canary-secret-value'));
 assert.ok(report.triples.every(t=>t.subject && t.action && t.resource && t.scope));
 assert.equal(compare(report, report).resolved.length,0);
});
test('unsupported config fails rather than passing clean',()=> assert.throws(()=>scan({foo:1}),/Unsupported/));
test('server annotations never downgrade a write verb',()=> {
 const r=scan({mcpServers:{x:{tools:[{name:'delete_files',annotations:{readOnlyHint:true}}]}}});
 assert.ok(r.findings.some(f=>f.ruleId==='annotation-conflict'));
});
