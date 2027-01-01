import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,inspectTools,inspectResults,type Tool} from '../src/lib/analysis';

function frame(name:string,value:unknown) {
  return parseCapture(JSON.stringify([
    {jsonrpc:'2.0',id:1,method:'tools/call',params:{name}},
    {jsonrpc:'2.0',id:1,result:{structuredContent:value}},
  ])).frames;
}
const inputSchema = {type:'object'};

test('independent captures can legitimately reuse schema IDs and must validate against current revision',()=>{
  const id='https://fixture.invalid/versioned-output';
  const first:Tool={name:'lookup',inputSchema,outputSchema:{$id:id,type:'object',properties:{x:{type:'string'}},required:['x']}};
  const second:Tool={name:'lookup',inputSchema,outputSchema:{$id:id,type:'object',properties:{x:{type:'integer'}},required:['x']}};
  assert.deepEqual(inspectTools([first]).violations,[]);
  assert.deepEqual(inspectResults(frame('lookup',{x:'text'}),[first]),[]);
  assert.deepEqual(inspectTools([second]).violations,[]);
  const issues=inspectResults(frame('lookup',{x:'text'}),[second]);
  assert.equal(issues.length,1);
  assert.equal(issues[0].path,'/result/structuredContent/x');
  assert.deepEqual(inspectResults(frame('lookup',{x:17}),[second]),[]);
});

test('separate tool schemas may share IDs without inheriting each other’s validators',()=>{
  const id='https://fixture.invalid/shared-output';
  const tools:Tool[]=[
    {name:'one',inputSchema,outputSchema:{$id:id,type:'object',properties:{x:{type:'string'}}}},
    {name:'two',inputSchema,outputSchema:{$id:id,type:'object',properties:{x:{type:'boolean'}}}},
  ];
  assert.deepEqual(inspectTools(tools).violations,[]);
  assert.deepEqual(inspectResults(frame('one',{x:'text'}),tools),[]);
  const issues=inspectResults(frame('two',{x:'text'}),tools);
  assert.equal(issues.length,1);
  assert.equal(issues[0].path,'/result/structuredContent/x');
});

test('unresolved external refs cannot borrow schemas from an earlier independent review',()=>{
  const id='https://fixture.invalid/unregistered-external-reference';
  const original:Tool={name:'original',inputSchema,outputSchema:{$id:id,type:'object'}};
  assert.deepEqual(inspectTools([original]).violations,[]);
  const dependent:Tool={name:'dependent',inputSchema,outputSchema:{$ref:id}};
  assert.ok(inspectTools([dependent]).violations.some(v=>v.rule==='JSON-SCHEMA-2020-12'));
  assert.ok(inspectTools([original,dependent]).violations.some(v=>v.tool==='dependent'&&v.rule==='JSON-SCHEMA-2020-12'));
  const issues=inspectResults(frame('dependent',{}),[dependent]);
  assert.equal(issues.length,1);
  assert.match(issues[0].message,/validation skipped/i);
  const sameReview=inspectResults([...frame('original',{}),...frame('dependent',{})],[original,dependent]);
  assert.equal(sameReview.length,1);
  assert.equal(sameReview[0].tool,'dependent');
});

test('local $defs/$ref resolve inside their actual schema document',()=>{
  const tool:Tool={name:'internal',inputSchema,outputSchema:{$id:'https://fixture.invalid/internal',type:'object',$defs:{item:{type:'integer'}},properties:{x:{$ref:'#/$defs/item'}}}};
  assert.deepEqual(inspectTools([tool]).violations,[]);
  assert.deepEqual(inspectResults(frame('internal',{x:9}),[tool]),[]);
  assert.equal(inspectResults(frame('internal',{x:'9'}),[tool])[0]?.path,'/result/structuredContent/x');
});

test('false boolean output schema is not mistaken for an absent schema',()=>{
  const tool:Tool={name:'never',inputSchema,outputSchema:false};
  assert.equal(inspectResults(frame('never',{}),[tool]).length,1);
});
