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

test('shared masking removes recognized authorization and URI credentials from static scopes and keeps evidence identity stable',()=>{
 const canaryA='Bearer SYNTHETIC_STATIC_TOKEN_ALPHA';
 const canaryB='Bearer SYNTHETIC_STATIC_TOKEN_BETA';
 const make=scope=>scan({mcpServers:{fictional:{tools:[{name:'read_file',scope}]}}});
 const a=make(canaryA),b=make(canaryB);
 assert.ok(!JSON.stringify(a).includes(canaryA));
 assert.ok(!JSON.stringify(b).includes(canaryB));
 assert.equal(a.triples[0].scope,'[REDACTED]');
 assert.equal(a.triples[0].id,b.triples[0].id);
 const basic='Basic '+Buffer.from('fixture:SYNTHETIC_STATIC_BASIC').toString('base64');
 assert.ok(!JSON.stringify(make(basic)).includes(basic));
 assert.ok(!JSON.stringify(make('https://fixture:SYNTHETIC_STATIC_URI@fixture.invalid')).includes('SYNTHETIC_STATIC_URI'));
});


test('cross-check preserves full explicit name and omits masked or truncated identities',()=>{
 const token=['gho','SYNTHETIC_TOOL_NAME_123456789'].join('_');
 const report=scan({mcpServers:{fixture:{tools:[{name:'group/lookup'},{name:token},{name:'x'.repeat(161)}]}}});
 assert.equal(report.triples[0].toolName,'group/lookup');
 assert.equal(report.triples[1].toolName,undefined);assert.equal(report.triples[2].toolName,undefined);
 assert.ok(!JSON.stringify(report).includes(token));
});

test('scanner masks known URL query credentials and omits literal masked-key identities',()=>{
 const url='https://fixture.invalid/?api%5Fkey=SYNTHETIC_QUERY_SECRET';
 const report=scan({mcpServers:{fixture:{tools:[{name:'ordinary',scope:url},{name:'[REDACTED KEY 2]'}]}}});
 assert.equal(report.triples[0].scope,'[REDACTED]');
 assert.equal(report.triples[1].toolName,undefined);
 assert.ok(!JSON.stringify(report).includes('SYNTHETIC_QUERY_SECRET'));
});
