import type {ValidateFunction} from 'ajv';

// A reviewer owns this compiler for one capture and one validation policy.
// Equal JSON schema objects may share a successful compile; do not collapse
// lossy numeric values or reuse another capture's registered schema context.
export function createCachedSchemaCompiler(compile:(schema:object|boolean)=>ValidateFunction){
 const byObject=new WeakMap<object,ValidateFunction>();
 const byJSON=new Map<string,ValidateFunction>();
 return (schema:object|boolean):ValidateFunction=>{
  const reference=schema!==null&&typeof schema==='object'?schema:null;
  const previous=reference?byObject.get(reference):undefined;
  if(previous)return previous;
  let key:string|undefined;
  if(reference||typeof schema==='boolean'){
   let lossy=false;
   try{
    const candidate=JSON.stringify(schema,(_name,value)=>{
     if(typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0)||Number.isInteger(value)&&!Number.isSafeInteger(value)))lossy=true;
     if(value===undefined||typeof value==='function'||typeof value==='symbol')lossy=true;
     return value;
    });
    if(!lossy&&typeof candidate==='string'&&candidate.length<=1_048_576)key=candidate;
   }catch{/* Non-JSON values cannot participate in structural reuse. */}
  }
  const shared=key===undefined?undefined:byJSON.get(key);
  if(shared){if(reference)byObject.set(reference,shared);return shared;}
  const validated=compile(schema);
  if(reference)byObject.set(reference,validated);
  if(key!==undefined&&byJSON.size<2000)byJSON.set(key,validated);
  return validated;
 };
}
