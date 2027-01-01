import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture} from '../src/lib/analysis';

const tool={name:'fixture',inputSchema:{type:'object'}};
const cursor='SYNTHETIC_CONTINUATION_ONLY';
const paged={tools:[tool],nextCursor:cursor};
const parse=(input:unknown)=>parseCapture(JSON.stringify(input));

test('standalone and direct tool-list pages carry bounded pagination coverage, not raw cursor metadata',()=>{
  for(const input of [
    {jsonrpc:'2.0',id:1,result:paged},
    {result:paged},
    paged,
  ]){
    const capture=parse(input);
    assert.equal(capture.surfaceCoverage,'pagination-observed');
    assert.equal(capture.frames.length,0);
    assert.equal(capture.tools.length,1);
    assert.ok(!JSON.stringify(capture).includes(cursor),'orphan/direct cursor must not become retained metadata');
  }
});

test('matched tools/list continuation remains marked even when a terminal page is observed',()=>{
  const capture=parse([
    {jsonrpc:'2.0',id:1,method:'tools/list'},
    {jsonrpc:'2.0',id:1,result:paged},
    {jsonrpc:'2.0',id:2,method:'tools/list',params:{cursor}},
    {jsonrpc:'2.0',id:2,result:{tools:[{...tool,name:'later_fixture'}]}},
  ]);
  assert.equal(capture.surfaceCoverage,'pagination-observed');
  assert.equal(capture.frames.length,2);
  assert.equal(capture.tools.length,2);
});

test('cursor-bearing request means earlier pages may be absent, even without nextCursor',()=>{
  const capture=parse([
    {jsonrpc:'2.0',id:1,method:'tools/list',params:{cursor}},
    {jsonrpc:'2.0',id:1,result:{tools:[tool]}},
  ]);
  assert.equal(capture.surfaceCoverage,'pagination-observed');
});

test('ordinary surfaces and unrelated RPC result cursors do not certify or invent pagination',()=>{
  const capture=parse([
    {jsonrpc:'2.0',id:1,method:'tools/list'},
    {jsonrpc:'2.0',id:1,result:{tools:[tool]}},
    {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'fixture',cursor}},
    {jsonrpc:'2.0',id:2,result:{structuredContent:{nextCursor:cursor}}},
  ]);
  assert.equal(capture.surfaceCoverage,'observed');
  assert.equal(parse([tool]).surfaceCoverage,'observed');
});
