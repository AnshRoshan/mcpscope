import {test} from 'node:test';
import assert from 'node:assert/strict';
import Ajv2020 from 'ajv/dist/2020.js';
import {createCachedSchemaCompiler} from '../src/lib/schema-compiler';
import {createOutputSchemaCompiler,inspectTools,inspectResults,parseCapture} from '../src/lib/analysis';
import {createInputArgumentReviewer} from '../src/lib/input-schema-review';

test('capture-local compiler reuses 499 exact JSON schema copies but not distinct constraints or another policy',()=>{
 const ajv=new Ajv2020({strict:false,addUsedSchema:false});let compiled=0;
 const compile=createCachedSchemaCompiler(schema=>{compiled++;return ajv.compile(schema);});
 const first={type:'object',properties:{value:{type:'integer',minimum:0}},required:['value']};
 const same=compile(first);
 for(let i=0;i<499;i++){const next=compile(JSON.parse(JSON.stringify(first)));assert.equal(next,same);assert.equal(next({value:i}),true);}
 assert.equal(compiled,1);
 const other=compile({...first,properties:{value:{type:'integer',minimum:500}}});
 assert.notEqual(other,same);assert.equal(other({value:499}),false);assert.equal(other({value:500}),true);assert.equal(compiled,2);
 const strict=createCachedSchemaCompiler(schema=>new Ajv2020({strict:false,strictSchema:true,logger:false,addUsedSchema:false}).compile(schema));
 assert.notEqual(strict(first),same);
 assert.throws(()=>strict({type:'object',unknownAssertion:'fictional'}));
});
test('lossy numeric serializations must not reuse a structurally keyed validator',()=>{
 // A fake synchronous compile makes the cache behavior deterministic without
 // depending on how a particular validator accepts lossy/direct JS numbers.
 const compiled:unknown[]=[];
 const compile=createCachedSchemaCompiler(schema=>{compiled.push(schema);const validate=((_:unknown)=>true) as ReturnType<Ajv2020['compile']>;return validate;});
 for(const value of [0,-0,Infinity,NaN,Number.MAX_SAFE_INTEGER+1,Number.MAX_SAFE_INTEGER+1]){
  compile({const:value});
 }
 assert.equal(compiled.length,6);
 assert.equal(compile({const:0}),compile({const:0}));assert.equal(compiled.length,6);
});
test('same id across distinct schemas remains isolated, unresolved refs cannot borrow a previously compiled schema',()=>{
 const compile=createOutputSchemaCompiler();
 const a={$id:'https://fictional.invalid/same',type:'object',properties:{value:{type:'integer'}}};
 const b={$id:'https://fictional.invalid/same',type:'object',properties:{value:{type:'string'}}};
 assert.equal(compile(a)({value:1}),true);assert.equal(compile(b)({value:1}),false);
 assert.throws(()=>compile({$ref:'https://fictional.invalid/same'}));
 const input=createInputArgumentReviewer();
 assert.equal(input({value:1},{kind:'eligible',schema:a}).status,'valid');
 assert.equal(input({value:1},{kind:'eligible',schema:b}).status,'invalid');
 assert.equal(input({value:1},{kind:'eligible',schema:{$ref:'https://fictional.invalid/same'}}).reason,'schema-invalid');
});
test('async output schemas never invoke promise validation or falsely imply conformity',()=>{
 const cap=parseCapture(JSON.stringify([{tools:[{name:'fixture',inputSchema:{type:'object'},outputSchema:{$async:true,type:'object',required:['value']}}]},{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fixture'}},{jsonrpc:'2.0',id:1,result:{structuredContent:{}}}]));
 const compile=createOutputSchemaCompiler();
 assert.deepEqual(inspectTools(cap.tools,compile).violations,[]);
 const issues=inspectResults(cap.frames,cap.tools,cap.schemaEvidence,compile);
 assert.equal(issues.length,1);assert.match(issues[0].message,/validation skipped.*compiled or evaluated independently/);assert.equal(issues[0].reason,undefined);
 assert.equal(cap.frames[0].status,'ok');
});
