import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewInputArguments,createInputArgumentReviewer,type InputSchemaEvidence} from '../src/lib/input-schema-review';
const eligible=(schema:unknown):InputSchemaEvidence=>({kind:'eligible',schema});
const objectSchema={type:'object',properties:{value:{type:'integer'}},required:['value'],additionalProperties:false};
const invalid=(args:unknown,schema:unknown)=>reviewInputArguments(args,eligible(schema));
test('ordinary object arguments independently conform or fail required/type/additional constraints',()=>{
 assert.deepEqual(invalid({value:1},objectSchema),{status:'valid',reason:'conforms',issues:[]});
 for(const [args,rule] of [[{},'required'],[{value:'1'},'type'],[{value:1,extra:true},'additionalProperties']] as const){
  const result=invalid(args,objectSchema);assert.equal(result.status,'invalid');assert.equal(result.reason,'schema-violation');assert.equal(result.issues.length,1);assert.equal(result.issues[0].rule,`INPUT-SCHEMA-${rule}`);assert.equal(result.issues[0].path,'/params/arguments');
 }
});
test('ambiguous/unobserved/absent schema evidence is explicitly skipped and never borrowed',()=>{
 for(const kind of ['ambiguous','unobserved','absent'] as const){
  const result=reviewInputArguments({value:1},{kind});assert.equal(result.status,'skipped');assert.equal(result.reason,`schema-${kind}`);assert.match(result.issues[0].message,/validation skipped/i);
 }
});
test('omitted optional arguments are empty object; explicit null, array or primitive arguments fail shape',()=>{
 assert.equal(invalid(undefined,{type:'object'}).status,'valid');assert.equal(invalid(undefined,objectSchema).issues[0].rule,'INPUT-SCHEMA-required');
 for(const args of [null,[],2,'literal',false]){const result=invalid(args,objectSchema);assert.equal(result.status,'invalid');assert.equal(result.reason,'arguments-shape');}
 assert.equal(invalid({value:Infinity},objectSchema).reason,'arguments-shape');
});
test('malformed, unresolved, unsupported and async schema validation is skipped with generic evidence-safe text',()=>{
 for(const schema of [undefined,null,[],{type:'invented'},{$ref:'https://synthetic.invalid/private-schema-id'},{$async:true,type:'object'},{unknownAssertion:'PRIVATE_RULE_PAYLOAD'},{type:'object',properties:{value:{type:'string',format:'PRIVATE_FORMAT_NAME'}}}]){
  const result=invalid({value:'PRIVATE_ARGUMENT'},schema);assert.equal(result.status,'skipped');assert.equal(result.reason,'schema-invalid');const serialized=JSON.stringify(result);assert.ok(!serialized.includes('PRIVATE_'));assert.ok(!serialized.includes('synthetic.invalid'));
 }
});
test('different schema IDs and local references are independent across validations',()=>{
 const schema=(type:string)=>({$id:'https://synthetic.invalid/schema',type:'object',properties:{value:{$ref:'#/$defs/value'}},required:['value'],$defs:{value:{type}}});
 assert.equal(invalid({value:7},schema('integer')).status,'valid');assert.equal(invalid({value:'seven'},schema('string')).status,'valid');assert.equal(invalid({value:7},schema('string')).status,'invalid');
 assert.equal(invalid({value:'seven'},{$ref:'https://synthetic.invalid/schema'}).status,'skipped');assert.equal(invalid({},true).status,'valid');assert.equal(invalid({},false).status,'invalid');
});
test('masking markers anywhere in args or schema make evidence indeterminate, including literal placeholders',()=>{
 for(const [args,schema] of [[{value:'[REDACTED]'},objectSchema],[{'[REDACTED KEY 2]':'fixture'},objectSchema],[{value:1},{type:'object',properties:{'[REDACTED KEY]':{type:'integer'}}}],[{value:1},{type:'object',properties:{value:{const:'[REDACTED]'}}}],[{value:'prefix_[REDACTED]_suffix'},objectSchema]] as const){
  const result=invalid(args,schema);assert.equal(result.status,'skipped');assert.equal(result.reason,'masked-evidence');assert.ok(!JSON.stringify(result).includes('[REDACTED'));
 }
});
test('issue content does not echo raw sensitive argument values, schema IDs, or dynamic property names',()=>{
 const secretName='SYNTHETIC_PRIVATE_PROPERTY_NAME',secretValue='SYNTHETIC_PRIVATE_PROPERTY_VALUE',schemaId='https://synthetic.invalid/PRIVATE_ID';
 const variants=[invalid({[secretName]:secretValue},{$id:schemaId,type:'object',properties:{[secretName]:{type:'integer'}}}),invalid({},{$id:schemaId,type:'object',required:[secretName]}),invalid({[secretName]:secretValue},{$id:schemaId,type:'object',additionalProperties:false}),invalid({value:secretValue},{$id:schemaId,type:'object',properties:{value:{const:'PRIVATE_EXPECTED_VALUE'}}})];
 for(const result of variants){assert.equal(result.status,'invalid');const serialized=JSON.stringify(result);for(const canary of [secretName,secretValue,schemaId,'PRIVATE_EXPECTED_VALUE'])assert.ok(!serialized.includes(canary));assert.equal(result.issues[0].path,'/params/arguments');}
});
test('bounded evidence is skipped rather than reported as nonconforming',()=>{
 let nested:unknown={};for(let i=0;i<35;i++)nested={nested};
 for(const [args,schema] of [[{value:nested},objectSchema],[{value:1},{type:'object',description:'x'.repeat(1_048_577)}],[{value:1},{type:'object',examples:Array.from({length:5},()=>Array(500).fill(0))}],[{value:Array(2001).fill(0)},objectSchema]] as const){
  const result=invalid(args,schema);assert.equal(result.status,'skipped');assert.equal(result.reason,'evidence-limit');
 }
});
test('validation neither coerces nor removes inputs, applies defaults, nor modifies schema',()=>{
 const args={value:'1',extra:'retained'};const schema={type:'object',properties:{value:{type:'integer',default:1}},additionalProperties:false};const beforeArgs=JSON.stringify(args),beforeSchema=JSON.stringify(schema);
 assert.equal(invalid(args,schema).status,'invalid');assert.equal(JSON.stringify(args),beforeArgs);assert.equal(JSON.stringify(schema),beforeSchema);
});

test('one capture reviewer reuses immutable schemas without registering them as other schema refs',()=>{
 const review=createInputArgumentReviewer();const a={$id:'https://synthetic.invalid/isolated',type:'object',properties:{value:{type:'integer'}}},b={$id:'https://synthetic.invalid/isolated',type:'object',properties:{value:{type:'string'}}};
 for(let i=0;i<100;i++)assert.equal(review({value:i},eligible(a)).status,'valid');
 assert.equal(review({value:'fixture'},eligible(b)).status,'valid');assert.equal(review({value:1},eligible(b)).status,'invalid');assert.equal(review({},eligible({$ref:'https://synthetic.invalid/isolated'})).reason,'schema-invalid');
 const other=createInputArgumentReviewer();assert.equal(other({},eligible({$ref:'https://synthetic.invalid/isolated'})).reason,'schema-invalid');
});
