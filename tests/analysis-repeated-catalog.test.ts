import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,inspectTools,inspectResults} from '../src/lib/analysis';

const baseline={name:'fixture',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{count:{type:'integer'}}}};
const changed={...baseline,outputSchema:{type:'object',properties:{count:{type:'string'}}}};
const other={name:'other_fixture',inputSchema:{type:'object'}};
const list=(id:number,tools:unknown[])=>[
  {jsonrpc:'2.0',id,method:'tools/list'},
  {jsonrpc:'2.0',id,result:{tools}},
];
const call=[
  {jsonrpc:'2.0',id:100,method:'tools/call',params:{name:'fixture'}},
  {jsonrpc:'2.0',id:100,result:{structuredContent:{count:'wrong'}}},
];
const parse=(input:unknown)=>parseCapture(JSON.stringify(input));
const ambiguous=(tools:ReturnType<typeof parse>['tools'])=>inspectTools(tools).violations.filter(v=>v.rule==='MCP-TOOL-NAME-AMBIGUOUS');

test('exact repeated unpaginated catalog observations do not invent duplicate-name ambiguity',()=>{
  const capture=parse([...list(1,[baseline]),...list(2,[baseline]),...call]);
  assert.equal(capture.tools.length,1);
  assert.equal(capture.frames.length,3,'recorded tool-list requests remain visible');
  assert.deepEqual(ambiguous(capture.tools),[]);
  const issues=inspectResults(capture.frames,capture.tools);
  assert.equal(issues.length,1);
  assert.equal(issues[0].path,'/result/structuredContent/count');
  assert.doesNotMatch(issues[0].message,/multiple observed definitions/);
});

test('exact repeats across direct, matched and orphan catalog shapes collapse only the derived surface',()=>{
  const capture=parse([{tools:[baseline]},...list(1,[baseline]),{jsonrpc:'2.0',id:2,result:{tools:[baseline]}}]);
  assert.equal(capture.tools.length,1);
  assert.equal(capture.frames.length,1);
  assert.deepEqual(capture.anomalies,['Message 4: orphan response id']);
});

test('distinct catalog revisions stay ambiguous; repeats of a revision do not multiply it',()=>{
  const capture=parse([...list(1,[baseline]),...list(2,[changed]),...list(3,[changed]),...call]);
  assert.equal(capture.tools.length,2);
  assert.equal(ambiguous(capture.tools).length,2);
  const issues=inspectResults(capture.frames,capture.tools);
  assert.equal(issues.length,1);
  assert.match(issues[0].message,/multiple observed definitions/);
});

test('a duplicate name within even an identical repeated catalog remains ambiguous',()=>{
  const capture=parse([...list(1,[baseline,baseline]),...list(2,[baseline,baseline])]);
  assert.equal(capture.tools.length,2);
  assert.equal(ambiguous(capture.tools).length,2);
});

test('distinct catalogs that overlap in one definition remain uncertain, not collapsed name-by-name',()=>{
  const capture=parse([...list(1,[baseline]),...list(2,[baseline,other])]);
  assert.equal(capture.tools.length,3);
  assert.equal(ambiguous(capture.tools).length,2);
});

test('multiple direct catalog observations do not hide changes by silently replacing earlier definitions',()=>{
  const capture=parse([{tools:[baseline]},{result:{tools:[changed]}}]);
  assert.equal(capture.tools.length,2);
  assert.equal(ambiguous(capture.tools).length,2);
});

test('raw-different definitions cannot collapse simply because masking makes them appear equal',()=>{
  const a={...baseline,description:'Bearer SYNTHETIC_REVIEW_ALPHA'};
  const b={...baseline,description:'Bearer SYNTHETIC_REVIEW_BETA'};
  const capture=parse([...list(1,[a]),...list(2,[b])]);
  assert.equal(capture.tools.length,2);
  assert.deepEqual(capture.tools[0],capture.tools[1]);
  assert.equal(ambiguous(capture.tools).length,2);
  assert.ok(!JSON.stringify(capture).includes('SYNTHETIC_REVIEW_'));
});

test('known pagination pages remain conservative even with an identical tool array',()=>{
  const response={tools:[baseline],nextCursor:'synthetic-page'};
  const capture=parse([
    {jsonrpc:'2.0',id:1,method:'tools/list'},{jsonrpc:'2.0',id:1,result:response},
    {jsonrpc:'2.0',id:2,method:'tools/list',params:{cursor:'synthetic-page'}},{jsonrpc:'2.0',id:2,result:{tools:[baseline]}},
  ]);
  assert.equal(capture.surfaceCoverage,'pagination-observed');
  assert.equal(capture.tools.length,2);
  assert.equal(ambiguous(capture.tools).length,2);
});
