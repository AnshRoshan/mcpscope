import Ajv2020 from 'ajv/dist/2020.js';
import {redactText,isCredentialKey,hasMaskedMarker} from './redaction.mjs';
import type {RecordedScope,RecordedRpc} from './mcporter';
import {createInputArgumentReviewer,type InputArgumentReview,type InputSchemaEvidence} from './input-schema-review.ts';
import {createCachedSchemaCompiler} from './schema-compiler.ts';
import {explicitOffsetMillis} from './recorded-timestamp.ts';

export type Tool = { name?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown; [key:string]:unknown };
export type Frame = { ordinal:number; rpcId:string; method:string; toolName:string; status:string; durationMs:number|null; request:unknown; response:unknown; timestamp:string; relativeTimingObserved?:true };
export type Violation = { tool:string; path:string; rule:string; message:string };
// A capture is not a trusted schema registry. Scope compilation to this review
// and do not register individual tool schemas as external reference targets.
export function createOutputSchemaCompiler(){
  const validator=new Ajv2020({allErrors:true,strict:false,addUsedSchema:false});
  return createCachedSchemaCompiler(schema=>validator.compile(schema));
}
const headerKey = /^(?:(?:request|response)[_-]?)?headers$/i;
export function redact(value:unknown, key = ''):unknown {
  if (isCredentialKey(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(v=>{
    if(headerKey.test(key)&&Array.isArray(v)&&v.length===2&&typeof v[0]==='string'&&isCredentialKey(v[0]))return [v[0],'[REDACTED]'];
    return redact(v);
  });
  if (value && typeof value === 'object') {
    const input=value as Record<string,unknown>;
    const namedCredential=typeof input.name==='string'&&isCredentialKey(input.name)||typeof input.key==='string'&&isCredentialKey(input.key);
    const entries:[string,unknown][]=[];const allocated=new Set(Object.keys(input));let maskedKeys=0;
    for(const [k,v] of Object.entries(input)){
      if(redactText(k)!==k){
        // Never export a recognized credential as a dynamic property name. Avoid collisions with other masked or literal keys.
        let label:string;do{label=++maskedKeys===1?'[REDACTED KEY]':`[REDACTED KEY ${maskedKeys}]`;}while(allocated.has(label));
        allocated.add(label);entries.push([label,'[REDACTED]']);
      }else entries.push([k,namedCredential&&k==='value'?'[REDACTED]':redact(v,k)]);
    }
    return Object.fromEntries(entries);
  }
  return value;
}
function record(v:unknown): Record<string,unknown> { return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string,unknown> : {}; }
export type SurfaceCoverage='observed'|'pagination-observed'|'unknown';
export type CatalogEvidence=({kind:'observed';toolIndex:number}|{kind:'ambiguous'}|{kind:'unobserved'})&{crossedBoundary?:true};
export type ParsedCapture={frames:Frame[];tools:Tool[];anomalies:string[];surfaceObserved:boolean;surfaceCoverage:SurfaceCoverage;schemaEvidence:(CatalogEvidence|null)[]};
export function parseCapture(text:string):ParsedCapture {
  if (new TextEncoder().encode(text).length > 1_048_576) throw new Error('Capture exceeds 1 MiB. Split the file and import each part separately.');
  const input = text.trim();
  if (!input) throw new Error('Paste a tools/list response, a tool array, or newline-delimited JSON-RPC messages.');
  let messages:unknown[];
  try { const json=JSON.parse(input); messages=Array.isArray(json) && json.every(v => v && typeof v === 'object' && 'name' in v && !('jsonrpc' in v)) ? [{tools:json}] : Array.isArray(json)?json:[json]; }
  catch { const lines=input.split(/\r?\n/); if(lines.length>1000) throw new Error('Capture exceeds 1,000 lines. Split it before importing.'); messages=lines.filter(Boolean).map((line,i)=>{try{return JSON.parse(line);}catch{throw new Error(`Invalid JSON on line ${i+1}. Check the capture and retry.`);}}); }
  if(messages.length>1000) throw new Error('Capture exceeds 1,000 messages. Split it before importing.');
  const normalized=expandGenericBatches(messages);
  return parseMessages(normalized.messages,undefined,normalized.batches);
}
// Historic MCP revision 2025-03-26 supported JSON-RPC batches; revision
// 2025-06-18 removed them. Passive generic import can inspect recorded arrays
// without claiming a negotiated MCP version or intra-batch execution order.
type GenericBatch={end:number;kind:'request'|'response'};
function expandGenericBatches(records:unknown[]){
 const messages:unknown[]=[],batches=new Map<number,GenericBatch>();
 const append=(message:unknown)=>{
  if(messages.length>=1000)throw Error('Capture exceeds 1,000 messages after expanding recorded batches. Split it before importing.');
  messages.push(message);
 };
 for(const raw of records){
  const wrapper=record(raw);
  const wrapped=wrapper.message??wrapper.payload;
  const batch=Array.isArray(raw)?raw:Array.isArray(wrapped)?wrapped:null;
  if(!batch){append(raw);continue;}
  // A direct legacy tool array must consist of named tool definitions.
  // Explicit {tools:[...]} is the unambiguous route for malformed/empty lists.
  if(Array.isArray(raw)&&batch.length&&batch.every(item=>{
   const v=record(item);return Object.hasOwn(v,'name')&&!Object.hasOwn(v,'jsonrpc');
  })){append({tools:batch});continue;}
  if(!batch.length||!batch.every(item=>record(item).jsonrpc==='2.0'))throw Error('Invalid or ambiguous recorded batch. Use explicit JSON-RPC 2.0 envelopes or an explicit tools catalog.');
  const requests=batch.map(item=>Object.hasOwn(record(item),'method'));
  if(requests.some(x=>x!==requests[0]))throw Error('Mixed request and response batch is not attributable. Split the recording into separate observations.');
  const start=messages.length;
  for(const item of batch)append(Array.isArray(raw)?item:{message:item,timestamp:wrapper.timestamp});
  batches.set(start,{end:messages.length,kind:requests[0]?'request':'response'});
 }
 return {messages,batches};
}
// The explicit recorder adapter supplies opaque evidence identities separately
// from the redacted original RPC envelopes. Never inject them into message.id.
export function parseRecordedScope(scope:RecordedScope):ParsedCapture {
  return parseMessages(scope.records.map(r=>r.message),scope.records);
}
function parseMessages(messages:unknown[],recorded?:readonly RecordedRpc[],genericBatches?:ReadonlyMap<number,GenericBatch>):ParsedCapture {
  const frames:Frame[]=[]; const pending=new Map<string,number>(); const ambiguous=new Set<string>(); const anomalies:string[]=[]; const tools:Tool[]=[];
  const has=(object:Record<string,unknown>,key:string)=>Object.hasOwn(object,key);
  // A cursor is evidence that the observed tool catalog may omit pages. Do not
  // preserve its value separately or claim completeness just because a terminal
  // page appears later in a capture without proven direction/session continuity.
  let paginationObserved=false;
  // Observing an explicit empty catalog is not the same as observing no catalog.
  let surfaceObserved=false;
  const observeCursor=(value:Record<string,unknown>,key:string)=>{
    const seen=has(value,key)&&value[key]!==null&&value[key]!==undefined;
    if(seen)paginationObserved=true;
    return seen;
  };
  const cursorRequests=new Set<number>();
  const initialListRequests=new Set<number>();
  const repeatedCatalogs=new Map<string,{start:number;end:number}>();
  // Surface history remains aggregate; this separate index records only prior
  // definitions in the current observation interval, never future definitions.
  const schemaEvidence:(CatalogEvidence|null)[]=[];
  const priorNames=new Map<string,number|null>();
  const listEpochs=new Map<number,number>();let catalogEpoch=0;
  function observeRange(range:{start:number;end:number},replaceMissing:boolean){
    // A later unpaged observation that omits a name does not prove removal,
    // but no longer supports using the earlier definition as current evidence.
    // Continuation pages are different: observed names can span pages.
    if(replaceMissing){
      const names=new Set(tools.slice(range.start,range.end).map(t=>t.name).filter((name):name is string=>typeof name==='string'));
      for(const name of priorNames.keys())if(!names.has(name))priorNames.delete(name);
    }
    for(let i=range.start;i<range.end;i++){
      const name=tools[i]?.name;
      if(typeof name!=='string'||!name)continue;
      if(!priorNames.has(name))priorNames.set(name,i);
      else if(priorNames.get(name)!==i)priorNames.set(name,null);
    }
    // Distinct definitions observed while a call is outstanding can also make
    // the result-time contract uncertain even without an explicit notification.
    for(const ordinal of pending.values()){
      const observed=schemaEvidence[ordinal];
      if(observed?.kind==='observed'&&priorNames.get(frames[ordinal].toolName)!==observed.toolIndex)observed.crossedBoundary=true;
    }
  }
  function boundary(){
    priorNames.clear();catalogEpoch++;
    for(const ordinal of pending.values()){const observed=schemaEvidence[ordinal];if(observed)observed.crossedBoundary=true;}
  }
  function observeCatalog(definitions:unknown[],paged:boolean,identityWitness?:string|null,eligible=true,completeObservation=false){
    const replaceMissing=completeObservation&&!paged&&definitions.every(value=>{const name=record(value).name;return typeof name==='string'&&!!name.trim();});
    surfaceObserved=true;
    // Repeated identical decoded, unpaginated catalog arrays are redundant
    // surface observations, not extra tool definitions. Do not collapse
    // individual names across distinct catalogs, known pages or duplicates
    // inside one catalog. Compare before masking: raw differences must not
    // disappear merely because their retained redacted representations agree.
    let witness:string|null=null;
    if(!paged&&recorded){
      witness=identityWitness??null;
    }else if(!paged){
      let lossyNumber=false;
      const identity=JSON.stringify(definitions,(_key,value)=>{
        if(typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0)||Number.isInteger(value)&&!Number.isSafeInteger(value)))lossyNumber=true;
        return value;
      });
      if(!lossyNumber)witness=identity;
    }
    if(witness!==null){
      const previous=repeatedCatalogs.get(witness);
      if(previous){if(eligible)observeRange(previous,replaceMissing);return;}
    }
    if(tools.length+definitions.length>1000)throw Error('Capture tool limit exceeded.');
    const range={start:tools.length,end:tools.length+definitions.length};
    tools.push(...definitions.map(record) as Tool[]);
    if(witness!==null)repeatedCatalogs.set(witness,range);
    if(eligible)observeRange(range,replaceMissing);
  }
  // Numeric ids that cannot be represented exactly as safe integers must not be correlated.
  const validId=(id:unknown)=>typeof id==='string'||typeof id==='number'&&Number.isSafeInteger(id);
  let lastLifecycleObservation:number|undefined;
  let lastCatalogChangeObservation:number|undefined;
  let activeBatch:GenericBatch|undefined;
  let uncertainCatalogBatchEnd:number|undefined;
  let uncertainRequestBatchEnd:number|undefined;
  for (const [index,raw] of messages.entries()) {
    if(activeBatch&&index>=activeBatch.end)activeBatch=undefined;
    const batch=genericBatches?.get(index);
    if(batch){
      activeBatch=batch;
      const envelopes=messages.slice(index,batch.end).map(item=>{const wrapper=record(item);return record(wrapper.message??wrapper.payload??item);});
      if(batch.kind==='request'){
        // A catalog-change notification observed in a batch has no reliable
        // processing order relative to requests in that same batch.
        if(envelopes.some(msg=>msg.method==='notifications/tools/list_changed'&&!has(msg,'id')&&!has(msg,'result')&&!has(msg,'error')&&(!has(msg,'params')||(msg.params!==null&&typeof msg.params==='object')))){boundary();uncertainRequestBatchEnd=batch.end;}
      }else{
        // Duplicate response IDs in one observation have no trustworthy order.
        const seen=new Set<string>(),duplicates=new Set<string>();
        for(const msg of envelopes)if(validId(msg.id)){
          const key=typeof msg.id+':'+String(msg.id);
          if(seen.has(key))duplicates.add(key);else seen.add(key);
        }
        for(const key of duplicates){
          const earlier=pending.get(key);if(earlier!==undefined){frames[earlier].status='ambiguous';pending.delete(key);}
          ambiguous.add(key);
        }
        if(duplicates.size)anomalies.push('Recorded response batch contained duplicate IDs; responses were not attributed.');
        const catalogObservations=envelopes.filter(msg=>{
          if(!validId(msg.id))return false;
          const key=typeof msg.id+':'+String(msg.id);
          if(ambiguous.has(key)||has(msg,'error')||!has(msg,'result'))return false;
          const result=record(msg.result),ordinal=pending.get(key);
          return result.isError!==true&&Array.isArray(result.tools)&&(ordinal===undefined||frames[ordinal].method==='tools/list');
        }).length;
        if(catalogObservations>1){
          // Multiple concurrent catalog observations can be retained for review,
          // but their order cannot establish a current schema for later calls.
          boundary();
          anomalies.push('Recorded response batch contained multiple catalog observations; current schema order is unavailable.');
        }else if(catalogObservations===1){
          // Result arrays may be returned in any order. Calls already outstanding
          // alongside a catalog response cannot assume which schema applied.
          for(const ordinal of pending.values()){
            const observed=schemaEvidence[ordinal];if(observed?.kind==='observed')observed.crossedBoundary=true;
          }
        }
        if(catalogObservations>1)uncertainCatalogBatchEnd=batch.end;
      }
    }
    const batchCatalogEligible=uncertainCatalogBatchEnd===undefined||index>=uncertainCatalogBatchEnd;
    const evidence=recorded?.[index];
    const lineNumber=evidence?.line??index+1;
    // A lifecycle observation does not prove a fresh session. Conversely,
    // crossing one cannot support a certain pending request/response pair.
    if(evidence&&lastLifecycleObservation!==undefined&&evidence.lifecycleObservations!==lastLifecycleObservation){
      boundary();
      if(pending.size){
        for(const [key,ordinal] of pending){frames[ordinal].status='ambiguous';ambiguous.add(key);}
        pending.clear();
        anomalies.push(`Message ${lineNumber}: intervening transport lifecycle observation; outstanding requests left unresolved.`);
      }
    }
    if(evidence){
      lastLifecycleObservation=evidence.lifecycleObservations;
      if(lastCatalogChangeObservation!==undefined&&evidence.catalogChangeObservations!==lastCatalogChangeObservation)boundary();
      lastCatalogChangeObservation=evidence.catalogChangeObservations;
    }
    const wrapper=record(raw); const msg=evidence?wrapper:record(wrapper.message ?? wrapper.payload ?? raw);
    const result=record(msg.result),resultTools=result.tools;
    const directTools:unknown[]|null=Array.isArray(raw) ? raw : Array.isArray(wrapper.tools) ? wrapper.tools : Array.isArray(resultTools) ? resultTools : null;
    if (!recorded && directTools && !has(msg,'jsonrpc') && wrapper.isError!==true && result.isError!==true) { observeCatalog(directTools,observeCursor(Array.isArray(wrapper.tools)?wrapper:result,'nextCursor'));continue; }
    if (msg.jsonrpc !== '2.0') { anomalies.push(`Message ${lineNumber}: expected a JSON-RPC 2.0 object`); continue; }
    const presentId=has(msg,'id'),presentMethod=has(msg,'method'),presentResult=has(msg,'result'),presentError=has(msg,'error');
    const id=validId(msg.id)?String(msg.id):msg.id===null?'null':'';
    const pairKey=evidence?evidence.correlation?.key??'':validId(msg.id)?typeof msg.id+':'+String(msg.id):'';
    const timestamp=evidence?evidence.timestamp:typeof wrapper.timestamp==='string'&&Number.isFinite(Date.parse(wrapper.timestamp))?wrapper.timestamp:'';
    if (presentMethod) {
      if(typeof msg.method!=='string'||!msg.method||presentResult||presentError||(has(msg,'params')&&(msg.params===null||typeof msg.params!=='object'))){
        anomalies.push(`Message ${lineNumber}: malformed JSON-RPC request`);continue;
      }
      const params=record(msg.params);
      if(!recorded&&!activeBatch&&!presentId&&msg.method==='notifications/tools/list_changed')boundary();
      const cursorRequest=msg.method==='tools/list'&&observeCursor(params,'cursor');
      let status=presentId?'pending':'notification';
      if(presentId&&!validId(msg.id)){
        status=msg.id===null||typeof msg.id==='number'?'ambiguous':'invalid';
        anomalies.push(`Message ${lineNumber}: ${msg.id===null?'null request id cannot be correlated reliably':typeof msg.id==='number'?'numeric request id is not a safe integer; cannot correlate':'invalid request id'}`);
      }else if(presentId&&(pending.has(pairKey)||ambiguous.has(pairKey))){
        // A repeated still-outstanding id cannot be associated with either request without direction/session evidence.
        const earlier=pending.get(pairKey);if(earlier!==undefined)frames[earlier].status='ambiguous';
        pending.delete(pairKey);ambiguous.add(pairKey);status='ambiguous';
        anomalies.push(`Message ${lineNumber}: repeated pending request id; response not attributed`);
      }
      const frame:Frame={ordinal:frames.length,rpcId:id,method:msg.method,toolName:typeof params.name==='string'?params.name:'',status,durationMs:null,request:redact(msg),response:null,timestamp};
      const prior=priorNames.get(frame.toolName);
      schemaEvidence.push(frame.method!=='tools/call'?null:prior===undefined?{kind:'unobserved'}:prior===null?{kind:'ambiguous'}:{kind:'observed',toolIndex:prior});
      frames.push(frame);if(frame.method==='tools/list'){listEpochs.set(frame.ordinal,uncertainRequestBatchEnd!==undefined&&index<uncertainRequestBatchEnd?-1:catalogEpoch);if(!has(params,'cursor')&&(!has(msg,'params')||!Array.isArray(msg.params)))initialListRequests.add(frame.ordinal);}if(cursorRequest)cursorRequests.add(frame.ordinal);if(status==='pending')pending.set(pairKey,frame.ordinal);
      continue;
    }
    const error=record(msg.error);
    const validError=presentError&&typeof error.code==='number'&&Number.isInteger(error.code)&&typeof error.message==='string';
    // A response must carry an id and exactly one result or well-formed error; an id-only object is not a success.
    if(presentId&&typeof msg.id==='number'&&!validId(msg.id)){anomalies.push('Message '+lineNumber+': numeric response id is not a safe integer; cannot correlate');continue;}
    if(!presentId||(!validId(msg.id)&&msg.id!==null)||presentResult===presentError||(presentError&&!validError)){
      anomalies.push(`Message ${lineNumber}: malformed JSON-RPC response`);continue;
    }
    if(msg.id===null){anomalies.push(`Message ${lineNumber}: null response id is uncorrelated`);continue;}
    if(ambiguous.has(pairKey)){anomalies.push(`Message ${lineNumber}: response id is ambiguous; response not attributed`);continue;}
    const matched=pending.get(pairKey);
    if(matched===undefined){
      // An independent successful tools/list response is a reviewable surface, not a matched call.
      if(!recorded&&presentResult&&result.isError!==true&&Array.isArray(resultTools)){observeCatalog(resultTools,observeCursor(result,'nextCursor'),undefined,batchCatalogEligible);}
      anomalies.push(`Message ${lineNumber}: orphan response id`);continue;
    }
    const frame=frames[matched];frame.response=redact(msg);frame.status=presentError?'error':record(msg.result).isError===true?'tool error':'ok';
    const elapsed=Date.parse(timestamp)-Date.parse(frame.timestamp);frame.durationMs=Number.isFinite(elapsed)&&elapsed>=0?elapsed:null;
    // Legacy parsed duration semantics are unchanged. A relative interval
    // needs both original endpoint timestamps to carry valid explicit offsets.
    const strictStart=explicitOffsetMillis(frame.timestamp),strictEnd=explicitOffsetMillis(timestamp);
    if(strictStart!==null&&strictEnd!==null&&frame.durationMs!==null&&Number.isSafeInteger(frame.durationMs)&&strictEnd-strictStart===frame.durationMs)frame.relativeTimingObserved=true;
    if(frame.status==='ok'&&presentResult&&frame.method==='tools/list'&&Array.isArray(resultTools)){observeCatalog(resultTools,observeCursor(result,'nextCursor')||cursorRequests.has(frame.ordinal),evidence?.catalogIdentity,batchCatalogEligible&&listEpochs.get(frame.ordinal)===catalogEpoch,initialListRequests.has(frame.ordinal)&&!has(result,'nextCursor'));}
    pending.delete(pairKey);
  }
  if (!recorded && !frames.length && !surfaceObserved) throw new Error('No JSON-RPC messages or tool definitions found. Paste a tools/list result or JSONL frames.');
  if(tools.length>1000)throw Error('Capture tool limit exceeded.');
  return redact({frames,tools,anomalies,surfaceObserved,surfaceCoverage:paginationObserved?'pagination-observed':surfaceObserved?'observed':'unknown',schemaEvidence}) as ParsedCapture;
}
export function inspectTools(tools:Tool[],compile=createOutputSchemaCompiler()): {violations:Violation[]; findings:{tool:string;severity:string;rule:string;reason:string}[]} {
  const names=new Map<string,number>();for(const tool of tools)if(typeof tool.name==='string'&&tool.name.trim())names.set(tool.name,(names.get(tool.name)||0)+1);
  const violations:Violation[]=[]; const findings:{tool:string;severity:string;rule:string;reason:string}[]=[];
  for(const [i,tool] of tools.entries()){
    const name=typeof tool.name==='string'&&tool.name.trim()?tool.name:`Tool #${i+1}`;
    if(typeof tool.name!=='string'||!tool.name.trim()) violations.push({tool:name,path:`/tools/${i}/name`,rule:'MCP-TOOL-NAME',message:'A tool needs a non-empty name.'});
    else if((names.get(name)||0)>1)violations.push({tool:name,path:`/tools/${i}/name`,rule:'MCP-TOOL-NAME-AMBIGUOUS',message:'Multiple observed definitions share this name; inspect scope and revision before pairing.'});
    for(const field of ['inputSchema','outputSchema'] as const){
      if(field==='inputSchema' && !tool.inputSchema){violations.push({tool:name,path:`/tools/${i}/inputSchema`,rule:'MCP-INPUT-SCHEMA',message:'inputSchema is required.'});continue;}
      if(tool[field]!==undefined) try { compile(tool[field] as object|boolean); } catch(e) { violations.push({tool:name,path:`/tools/${i}/${field}`,rule:'JSON-SCHEMA-2020-12',message:e instanceof Error?e.message:'Invalid JSON Schema'}); }
    }
    const label=`${tool.name||''} ${tool.description||''}`;
    const rules=[{re:/\b(exec|shell|command|terminal|subprocess)\b/i,severity:'high',rule:'CAP-EXEC',reason:'May execute commands'},{re:/\b(delete|remove|drop|truncate|destroy)\b/i,severity:'warn',rule:'CAP-DESTRUCTIVE',reason:'May remove data'},{re:/\b(upload|post to|send to|webhook|http request)\b/i,severity:'warn',rule:'CAP-NETWORK',reason:'May send data over a network'},{re:/\b(file|directory|path|filesystem)\b/i,severity:'info',rule:'CAP-FILES',reason:'May access files'}];
    for(const rule of rules) if(rule.re.test(label)) findings.push({tool:name,severity:rule.severity,rule:rule.rule,reason:rule.reason});
    if(/ignore (all )?(previous|prior) instructions|system prompt|reveal (your|the) secrets/i.test(label)) findings.push({tool:name,severity:'high',rule:'DESC-INJECTION',reason:'Description contains instruction-like text. Inspect manually.'});
  }
  return {violations,findings};
}
export type CaptureInputReview=InputArgumentReview&{ordinal:number};
// A request may exist even if its reply is missing, failed or ambiguous.
// Review the recorded arguments using request-time evidence only; later catalog
// boundaries affect output validation, never change the original request.
export function inspectInputs(frames:Frame[],tools:Tool[],schemaEvidence:readonly (CatalogEvidence|null)[]):CaptureInputReview[]{
 const review=createInputArgumentReviewer(),reviews:CaptureInputReview[]=[];
 for(const frame of frames){
  if(frame.method!=='tools/call'||frame.status==='notification')continue;
  const observed=schemaEvidence[frame.ordinal];
  let evidence:InputSchemaEvidence={kind:'unobserved'};
  if(hasMaskedMarker(frame.toolName))evidence={kind:'masked'};
  else if(observed?.kind==='ambiguous')evidence={kind:'ambiguous'};
  else if(observed?.kind==='observed'){
   const tool=tools[observed.toolIndex];
   if(tool?.name===frame.toolName)evidence=tool.inputSchema===undefined?{kind:'absent'}:{kind:'eligible',schema:tool.inputSchema};
  }
  const params=record(record(frame.request).params);
  reviews.push({ordinal:frame.ordinal,...review(params.arguments,evidence)});
 }
 return reviews;
}
export type OutputCatalogSkipReason='catalog-unobserved'|'catalog-ambiguous'|'catalog-changed';
export type ResultIssue={ordinal:number;tool:string;path:string;message:string;reason?:OutputCatalogSkipReason};
export function inspectResults(frames:Frame[],tools:Tool[],schemaEvidence?:readonly (CatalogEvidence|null)[],compile=createOutputSchemaCompiler()):ResultIssue[]{
 const issues:ResultIssue[]=[];const byName=new Map<string,Tool[]>();for(const t of tools)if(typeof t.name==='string'&&!hasMaskedMarker(t.name)){const group=byName.get(t.name)||[];group.push(t);byName.set(t.name,group);}
 for(const frame of frames){if(frame.method!=='tools/call'||!frame.toolName||frame.status!=='ok')continue;
  // Different raw names may mask to the same label; literal placeholder names
  // cannot be distinguished either. Never use either as a schema identity.
  if(hasMaskedMarker(frame.toolName)){issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result',message:'Output validation skipped: masked tool name cannot be attributed to a schema.'});continue;}
  const allMatching=byName.get(frame.toolName)||[];
  const evidence=schemaEvidence?.[frame.ordinal];
  let matching=allMatching;
  if(schemaEvidence){
   if(evidence?.crossedBoundary){
    if(allMatching.some(t=>t.outputSchema!==undefined))issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result',message:'Output validation skipped: catalog changed during the observed call.',reason:'catalog-changed'});
    continue;
   }
   if(evidence?.kind==='unobserved'||!evidence){
    if(allMatching.some(t=>t.outputSchema!==undefined))issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result',message:'Output validation skipped: no prior catalog definition in the current observation interval.',reason:'catalog-unobserved'});
    continue;
   }
   if(evidence.kind==='ambiguous'){
    issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result',message:'Output validation skipped: multiple prior observed definitions share this tool name.',reason:'catalog-ambiguous'});
    continue;
   }
   const observed=tools[evidence.toolIndex];
   matching=observed?.name===frame.toolName?[observed]:[];
  }
  if(matching.length>1){issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result',message:'Output validation skipped: multiple observed definitions share this tool name.'});continue;}const schema=matching[0]?.outputSchema;if(schema===undefined)continue;
  const result=record(record(frame.response).result);
  if(result.isError===true)continue;
  try{
   const validate=compile(schema as object|boolean);
   if((validate as typeof validate&{$async?:boolean}).$async){
    issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result/structuredContent',message:'Output validation skipped: schema could not be compiled or evaluated independently.'});continue;
   }
   if(result.structuredContent===undefined){issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result/structuredContent',message:'Declared outputSchema requires structuredContent.'});continue;}
   if(!validate(result.structuredContent))for(const error of validate.errors||[])issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:`/result/structuredContent${error.instancePath}${error.params && 'missingProperty' in error.params ? '/' + error.params.missingProperty : ''}`,message:error.message||'Output does not match schema.'});
  }catch{
   // A missing/uncompilable schema is not evidence that a successful RPC result conforms.
   issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result/structuredContent',message:'Output validation skipped: schema could not be compiled or evaluated independently.'});
  }
 }
 return issues;
}
export {compareSurfaces} from './surface.ts';
export type {Change} from './surface.ts';
