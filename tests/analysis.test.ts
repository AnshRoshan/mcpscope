import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCapture, inspectTools, inspectResults, redact, compareSurfaces } from '../src/lib/analysis';

test('pairs calls and extracts a tools surface from JSONL', () => {
  const capture = parseCapture('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"search","inputSchema":{"type":"object"}}]}}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search"}}\n{"jsonrpc":"2.0","id":2,"result":{"content":[]}}');
  assert.equal(capture.frames.length, 2);
  assert.equal(capture.frames[1].toolName, 'search');
  assert.equal(capture.tools.length, 1);
});
test('standalone tools/list response yields a surface without a matching request', () => {
 const capture=parseCapture('{"jsonrpc":"2.0","id":7,"result":{"tools":[{"name":"read","inputSchema":{"type":"object"}}]}}');
 assert.equal(capture.tools.length,1);
 assert.equal(capture.anomalies.length,1);
});
test('invalid schema is reported but missing optional description is not', () => {
  assert.equal(inspectTools([{name:'ok',inputSchema:{type:'object'}}]).violations.length, 0);
  assert.ok(inspectTools([{name:'bad',inputSchema:{type:'impossible'}}]).violations.length > 0);
});
test('structured tool results are checked against declared output schema',()=>{
 const parsed=parseCapture('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read"}}\n{"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"count":"wrong"}}}');
 const issues=inspectResults(parsed.frames,[{name:'read',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'number'}},required:['count']}}]);
 assert.equal(issues.length,1);
 assert.match(issues[0].path,/count/);
});
test('redacts nested credentials and detects added required fields', () => {
  assert.ok(JSON.stringify(redact({authorization:'Bearer SYNTHETIC_TEST_ONLY'})).includes('[REDACTED]'));
  const a = [{name:'search',inputSchema:{type:'object',properties:{q:{type:'string'}}}}];
  const b = [{name:'search',inputSchema:{type:'object',properties:{q:{type:'string'},limit:{type:'number'}},required:['limit']}}];
  assert.ok(compareSurfaces(a,b).some(x => x.breaking));
});
