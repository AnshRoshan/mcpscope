import Ajv2020 from 'ajv/dist/2020.js';
import {createCachedSchemaCompiler} from './schema-compiler.ts';

// The caller establishes schema eligibility and the scope/revision of the
// recorded request. This helper never picks a schema from a catalog or pairs RPCs.
export type InputSchemaEvidence={kind:'eligible';schema:unknown}|{kind:'ambiguous'}|{kind:'unobserved'}|{kind:'absent'}|{kind:'masked'};
export type InputReviewReason='conforms'|'schema-violation'|'arguments-shape'|'schema-ambiguous'|'schema-unobserved'|'schema-absent'|'schema-invalid'|'masked-evidence'|'evidence-limit';
export type InputArgumentReview={status:'valid'|'invalid'|'skipped';reason:InputReviewReason;issues:{path:string;rule:string;message:string}[]};
const path='/params/arguments';
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const issue=(status:'invalid'|'skipped',reason:InputReviewReason,rule:string,message:string):InputArgumentReview=>({status,reason,issues:[{path,rule,message}]});
const skipped=(reason:InputReviewReason,message:string)=>issue('skipped',reason,'INPUT-REVIEW-SKIPPED',message);

// No raw instance paths, property names, const/enum values, schema paths,
// validation parameters or thrown exceptions enter a result. Only fixed text
// and known constraint types are exposed to the review UI/export.
const constraintMessages:Record<string,string>={
  required:'A required argument is missing.',type:'An argument has an incompatible type.',additionalProperties:'A supplied argument is not allowed.',unevaluatedProperties:'A supplied argument is not evaluated by the schema.',
  enum:'An argument is outside the allowed choices.',const:'An argument does not match a fixed schema constraint.',minimum:'An argument is below an allowed bound.',maximum:'An argument is above an allowed bound.',exclusiveMinimum:'An argument is outside an exclusive lower bound.',exclusiveMaximum:'An argument is outside an exclusive upper bound.',
  minLength:'An argument is shorter than allowed.',maxLength:'An argument is longer than allowed.',pattern:'An argument does not satisfy a pattern constraint.',format:'An argument does not satisfy a format constraint.',multipleOf:'An argument does not satisfy a numeric constraint.',
  minItems:'An array argument has too few items.',maxItems:'An array argument has too many items.',uniqueItems:'An array argument contains repeated items.',minProperties:'An object argument has too few properties.',maxProperties:'An object argument has too many properties.',
  oneOf:'An argument does not satisfy the exclusive alternatives.',anyOf:'An argument does not satisfy the allowed alternatives.',allOf:'An argument does not satisfy a combined constraint.',not:'An argument matches an excluded constraint.',dependentRequired:'An argument is missing a dependent field.',propertyNames:'An argument property does not satisfy a name constraint.',
};
function inspectValue(value:unknown,limit:number):'ok'|'masked'|'invalid'|'limit'{
 const marker=/\[REDACTED(?: KEY(?: [0-9]+)?)?\]/;
 const stack:Array<[unknown,number]>=[[value,0]];let nodes=0,chars=0;
 while(stack.length){
  const [v,depth]=stack.pop()!;if(++nodes>limit||depth>32)return 'limit';
  if(typeof v==='string'){chars+=v.length;if(chars>1_048_576)return 'limit';if(marker.test(v))return 'masked';continue;}
  if(v===null||typeof v==='boolean')continue;
  if(typeof v==='number'){if(!Number.isFinite(v))return 'invalid';continue;}
  if(!Array.isArray(v)&&!object(v))return 'invalid';
  const entries=Object.entries(v as Record<string,unknown>);if(entries.length>2000)return 'limit';
  for(const [key,child] of entries){chars+=key.length;if(chars>1_048_576)return 'limit';if(marker.test(key))return 'masked';stack.push([child,depth+1]);}
 }
 return 'ok';
}

/** Validate only already supplied, eligible request arguments. Run inside the
 * existing bounded worker: schema compilation and regex validation are sync.
 * Omitted MCP arguments are represented as {}; explicit nonobjects are invalid.
 * This is a schema review, not proof of protocol state, execution, or permission.
 */
function review(argumentsValue:unknown,evidence:InputSchemaEvidence,compile:ReturnType<typeof createCachedSchemaCompiler>):InputArgumentReview {
 if(evidence.kind==='masked')return skipped('masked-evidence','Input validation skipped: masked tool identity is indeterminate.');
 if(evidence.kind==='ambiguous')return skipped('schema-ambiguous','Input validation skipped: the schema attribution is ambiguous.');
 if(evidence.kind==='unobserved')return skipped('schema-unobserved','Input validation skipped: no eligible schema was observed.');
 if(evidence.kind==='absent')return skipped('schema-absent','Input validation skipped: an eligible input schema is absent.');
 const schema=evidence.schema;
 if(!object(schema)&&typeof schema!=='boolean')return skipped('schema-invalid','Input validation skipped: schema could not be compiled or evaluated independently.');
 const args=argumentsValue===undefined?{}:argumentsValue;
 if(!object(args))return issue('invalid','arguments-shape','INPUT-ARGUMENTS-SHAPE','Supplied arguments must be a JSON object.');
 const schemaReview=inspectValue(schema,2000),argsReview=inspectValue(args,10000);
 if(schemaReview==='limit'||argsReview==='limit')return skipped('evidence-limit','Input validation skipped: supplied evidence exceeds review limits.');
 if(schemaReview==='masked'||argsReview==='masked')return skipped('masked-evidence','Input validation skipped: masked keys or values make the supplied evidence indeterminate.');
 if(schemaReview==='invalid')return skipped('schema-invalid','Input validation skipped: schema could not be compiled or evaluated independently.');
 if(argsReview==='invalid')return issue('invalid','arguments-shape','INPUT-ARGUMENTS-SHAPE','Supplied arguments must be a JSON object containing JSON values.');
 try{
  // No external loading or shared schema registration. Unknown assertion
  // keywords/formats are skipped rather than silently reported as valid.
  const validate=compile(schema);
  if((validate as typeof validate&{$async?:boolean}).$async)return skipped('schema-invalid','Input validation skipped: schema could not be compiled or evaluated independently.');
  const result=validate(args);
  if(result===true)return {status:'valid',reason:'conforms',issues:[]};
  if(result!==false)return skipped('schema-invalid','Input validation skipped: schema could not be compiled or evaluated independently.');
  const keyword=validate.errors?.[0]?.keyword;
  const known=typeof keyword==='string'&&Object.hasOwn(constraintMessages,keyword);
  return issue('invalid','schema-violation',known?`INPUT-SCHEMA-${keyword}`:'INPUT-SCHEMA','Supplied arguments do not satisfy the input schema. '+(known?constraintMessages[keyword]:'Review the supplied constraint manually.'));
 }catch{
  return skipped('schema-invalid','Input validation skipped: schema could not be compiled or evaluated independently.');
 }
}

// Use one lazy, isolated reviewer for a capture. Immutable schema objects can
// reuse Ajv's compile cache, but unrelated captures share no registry/state.
export function createInputArgumentReviewer(){
 let validator:Ajv2020|undefined;
 const getValidator=()=>validator??=new Ajv2020({allErrors:false,strict:false,strictSchema:true,logger:false,addUsedSchema:false,ownProperties:true,coerceTypes:false,useDefaults:false,removeAdditional:false});
 const compile=createCachedSchemaCompiler(schema=>getValidator().compile(schema));
 return (argumentsValue:unknown,evidence:InputSchemaEvidence)=>review(argumentsValue,evidence,compile);
}
export function reviewInputArguments(argumentsValue:unknown,evidence:InputSchemaEvidence):InputArgumentReview {
 return createInputArgumentReviewer()(argumentsValue,evidence);
}
