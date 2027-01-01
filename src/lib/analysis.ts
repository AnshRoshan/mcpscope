import Ajv2020 from 'ajv/dist/2020.js';
import {redactText} from './redaction.mjs';

export type Tool = { name?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown; [key:string]:unknown };
export type Frame = { ordinal:number; rpcId:string; method:string; toolName:string; status:string; durationMs:number|null; request:unknown; response:unknown; timestamp:string };
export type Violation = { tool:string; path:string; rule:string; message:string };
const ajv = new Ajv2020({allErrors:true,strict:false});
const secretKey = /^(authorization|proxy[_-]?authorization|cookie|set-cookie|x-api-key|api[_-]?key|(?:access|refresh|session)[_-]?token|token|password|client[_-]?secret|secret|private[_-]?key|(?:aws[_-]?)?secret[_-]?access[_-]?key|database[_-]?url|connection[_-]?string)$/i;
const headerKey = /^(?:(?:request|response)[_-]?)?headers$/i;
export function redact(value:unknown, key = ''):unknown {
  if (secretKey.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(v=>{
    if(headerKey.test(key)&&Array.isArray(v)&&v.length===2&&typeof v[0]==='string'&&secretKey.test(v[0]))return [v[0],'[REDACTED]'];
    return redact(v);
  });
  if (value && typeof value === 'object') {
    const input=value as Record<string,unknown>;
    const namedCredential=typeof input.name==='string'&&secretKey.test(input.name)||typeof input.key==='string'&&secretKey.test(input.key);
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
export function parseCapture(text:string): {frames:Frame[]; tools:Tool[]; anomalies:string[]} {
  if (new TextEncoder().encode(text).length > 1_048_576) throw new Error('Capture exceeds 1 MiB. Split the file and import each part separately.');
  const input = text.trim();
  if (!input) throw new Error('Paste a tools/list response, a tool array, or newline-delimited JSON-RPC messages.');
  let messages:unknown[];
  try { const json=JSON.parse(input); messages=Array.isArray(json) && json.every(v => v && typeof v === 'object' && 'name' in v && !('jsonrpc' in v)) ? [{tools:json}] : Array.isArray(json)?json:[json]; }
  catch { const lines=input.split(/\r?\n/); if(lines.length>1000) throw new Error('Capture exceeds 1,000 lines. Split it before importing.'); messages=lines.filter(Boolean).map((line,i)=>{try{return JSON.parse(line);}catch{throw new Error(`Invalid JSON on line ${i+1}. Check the capture and retry.`);}}); }
  if(messages.length>1000) throw new Error('Capture exceeds 1,000 messages. Split it before importing.');
  const frames:Frame[]=[]; const pending=new Map<string,number>(); const ambiguous=new Set<string>(); const anomalies:string[]=[]; let tools:Tool[]=[];
  const has=(object:Record<string,unknown>,key:string)=>Object.hasOwn(object,key);
  // Numeric ids that cannot be represented exactly as safe integers must not be correlated.
  const validId=(id:unknown)=>typeof id==='string'||typeof id==='number'&&Number.isSafeInteger(id);
  for (const [index,raw] of messages.entries()) {
    const wrapper=record(raw); const msg=record(wrapper.message ?? wrapper.payload ?? raw);
    const resultTools=record(msg.result).tools;
    const directTools:unknown[]|null=Array.isArray(raw) ? raw : Array.isArray(wrapper.tools) ? wrapper.tools : Array.isArray(resultTools) ? resultTools : null;
    if (directTools && !has(msg,'jsonrpc')) { tools=directTools.map(record) as Tool[]; continue; }
    if (msg.jsonrpc !== '2.0') { anomalies.push(`Message ${index+1}: expected a JSON-RPC 2.0 object`); continue; }
    const presentId=has(msg,'id'),presentMethod=has(msg,'method'),presentResult=has(msg,'result'),presentError=has(msg,'error');
    const id=validId(msg.id)?String(msg.id):msg.id===null?'null':'';
    const pairKey=validId(msg.id)?typeof msg.id+':'+String(msg.id):'';
    const timestamp=typeof wrapper.timestamp==='string'&&Number.isFinite(Date.parse(wrapper.timestamp))?wrapper.timestamp:'';
    if (presentMethod) {
      if(typeof msg.method!=='string'||!msg.method||presentResult||presentError||(has(msg,'params')&&(msg.params===null||typeof msg.params!=='object'))){
        anomalies.push(`Message ${index+1}: malformed JSON-RPC request`);continue;
      }
      const params=record(msg.params);
      let status=presentId?'pending':'notification';
      if(presentId&&!validId(msg.id)){
        status=msg.id===null||typeof msg.id==='number'?'ambiguous':'invalid';
        anomalies.push(`Message ${index+1}: ${msg.id===null?'null request id cannot be correlated reliably':typeof msg.id==='number'?'numeric request id is not a safe integer; cannot correlate':'invalid request id'}`);
      }else if(presentId&&(pending.has(pairKey)||ambiguous.has(pairKey))){
        // A repeated still-outstanding id cannot be associated with either request without direction/session evidence.
        const earlier=pending.get(pairKey);if(earlier!==undefined)frames[earlier].status='ambiguous';
        pending.delete(pairKey);ambiguous.add(pairKey);status='ambiguous';
        anomalies.push(`Message ${index+1}: repeated pending request id; response not attributed`);
      }
      const frame:Frame={ordinal:frames.length,rpcId:id,method:msg.method,toolName:typeof params.name==='string'?params.name:'',status,durationMs:null,request:redact(msg),response:null,timestamp};
      frames.push(frame); if(status==='pending')pending.set(pairKey,frame.ordinal);
      continue;
    }
    const error=record(msg.error);
    const validError=presentError&&typeof error.code==='number'&&Number.isInteger(error.code)&&typeof error.message==='string';
    // A response must carry an id and exactly one result or well-formed error; an id-only object is not a success.
    if(presentId&&typeof msg.id==='number'&&!validId(msg.id)){anomalies.push('Message '+(index+1)+': numeric response id is not a safe integer; cannot correlate');continue;}
    if(!presentId||(!validId(msg.id)&&msg.id!==null)||presentResult===presentError||(presentError&&!validError)){
      anomalies.push(`Message ${index+1}: malformed JSON-RPC response`);continue;
    }
    if(msg.id===null){anomalies.push(`Message ${index+1}: null response id is uncorrelated`);continue;}
    if(ambiguous.has(pairKey)){anomalies.push(`Message ${index+1}: response id is ambiguous; response not attributed`);continue;}
    const matched=pending.get(pairKey);
    if(matched===undefined){
      // An independent successful tools/list response is a reviewable surface, not a matched call.
      if(presentResult&&Array.isArray(resultTools))tools.push(...resultTools.map(record) as Tool[]);
      anomalies.push(`Message ${index+1}: orphan response id`);continue;
    }
    const frame=frames[matched];frame.response=redact(msg);frame.status=presentError?'error':record(msg.result).isError===true?'tool error':'ok';
    const elapsed=Date.parse(timestamp)-Date.parse(frame.timestamp);frame.durationMs=Number.isFinite(elapsed)&&elapsed>=0?elapsed:null;
    if(presentResult&&frame.method==='tools/list'&&Array.isArray(resultTools))tools.push(...resultTools.map(record) as Tool[]);
    pending.delete(pairKey);
  }
  if (!frames.length && !tools.length) throw new Error('No JSON-RPC messages or tool definitions found. Paste a tools/list result or JSONL frames.');
  if(tools.length>1000)throw Error('Capture tool limit exceeded.');
  return redact({frames,tools,anomalies}) as {frames:Frame[];tools:Tool[];anomalies:string[]};
}
export function inspectTools(tools:Tool[]): {violations:Violation[]; findings:{tool:string;severity:string;rule:string;reason:string}[]} {
  const violations:Violation[]=[]; const findings:{tool:string;severity:string;rule:string;reason:string}[]=[];
  for(const [i,tool] of tools.entries()){
    const name=typeof tool.name==='string'&&tool.name.trim()?tool.name:`Tool #${i+1}`;
    if(typeof tool.name!=='string'||!tool.name.trim()) violations.push({tool:name,path:`/tools/${i}/name`,rule:'MCP-TOOL-NAME',message:'A tool needs a non-empty name.'});
    for(const field of ['inputSchema','outputSchema'] as const){
      if(field==='inputSchema' && !tool.inputSchema){violations.push({tool:name,path:`/tools/${i}/inputSchema`,rule:'MCP-INPUT-SCHEMA',message:'inputSchema is required.'});continue;}
      if(tool[field]!==undefined) try { ajv.compile(tool[field] as object); } catch(e) { violations.push({tool:name,path:`/tools/${i}/${field}`,rule:'JSON-SCHEMA-2020-12',message:e instanceof Error?e.message:'Invalid JSON Schema'}); }
    }
    const label=`${tool.name||''} ${tool.description||''}`;
    const rules=[{re:/\b(exec|shell|command|terminal|subprocess)\b/i,severity:'high',rule:'CAP-EXEC',reason:'May execute commands'},{re:/\b(delete|remove|drop|truncate|destroy)\b/i,severity:'warn',rule:'CAP-DESTRUCTIVE',reason:'May remove data'},{re:/\b(upload|post to|send to|webhook|http request)\b/i,severity:'warn',rule:'CAP-NETWORK',reason:'May send data over a network'},{re:/\b(file|directory|path|filesystem)\b/i,severity:'info',rule:'CAP-FILES',reason:'May access files'}];
    for(const rule of rules) if(rule.re.test(label)) findings.push({tool:name,severity:rule.severity,rule:rule.rule,reason:rule.reason});
    if(/ignore (all )?(previous|prior) instructions|system prompt|reveal (your|the) secrets/i.test(label)) findings.push({tool:name,severity:'high',rule:'DESC-INJECTION',reason:'Description contains instruction-like text. Inspect manually.'});
  }
  return {violations,findings};
}
export type ResultIssue={ordinal:number;tool:string;path:string;message:string};
export function inspectResults(frames:Frame[],tools:Tool[]):ResultIssue[]{
 const issues:ResultIssue[]=[];const byName=new Map(tools.map(t=>[t.name,t]));
 for(const frame of frames){if(frame.method!=='tools/call'||!frame.toolName||frame.status!=='ok')continue;
  const schema=byName.get(frame.toolName)?.outputSchema;if(!schema)continue;
  const result=record(record(frame.response).result);
  if(result.isError===true)continue;
  if(result.structuredContent===undefined){issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:'/result/structuredContent',message:'Declared outputSchema requires structuredContent.'});continue;}
  try{const validate=ajv.compile(schema as object);if(!validate(result.structuredContent))for(const error of validate.errors||[])issues.push({ordinal:frame.ordinal,tool:frame.toolName,path:`/result/structuredContent${error.instancePath}${error.params && 'missingProperty' in error.params ? '/' + error.params.missingProperty : ''}`,message:error.message||'Output does not match schema.'});}catch{/* invalid definition is reported separately by inspectTools */}
 }
 return issues;
}
export type Change={tool:string;kind:string;detail:string;breaking:boolean};
export function compareSurfaces(before:Tool[],after:Tool[]):Change[]{
  const a=new Map(before.map(t=>[t.name,t])); const b=new Map(after.map(t=>[t.name,t])); const changes:Change[]=[];
  for(const [name,old] of a){if(!b.has(name)){changes.push({tool:name||'',kind:'removed',detail:'Tool removed',breaking:true});continue;}
    const next=b.get(name)!;
    for(const field of ['inputSchema','outputSchema'] as const){const left=record(old[field]),right=record(next[field]); const lp=record(left.properties),rp=record(right.properties);
      for(const p of Object.keys(lp)) if(!(p in rp)) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} removed`,breaking:true});
      for(const p of Object.keys(rp)) if(!(p in lp)) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} added`,breaking:false});
      for(const p of Object.keys(rp)) if(p in lp && JSON.stringify(lp[p])!==JSON.stringify(rp[p])) changes.push({tool:name||'',kind:'schema',detail:`${field}.${p} changed: ${JSON.stringify(lp[p])} → ${JSON.stringify(rp[p])}`,breaking:true});
      const lr=Array.isArray(left.required)?left.required:[],rr=Array.isArray(right.required)?right.required:[];
      for(const p of rr) if(!lr.includes(p)) changes.push({tool:name||'',kind:'required',detail:`${field}.${p} became required`,breaking:true});
      for(const p of lr) if(!rr.includes(p)) changes.push({tool:name||'',kind:'required',detail:`${field}.${p} no longer required`,breaking:false});
    }
    if(old.description!==next.description) changes.push({tool:name||'',kind:'description',detail:`${old.description||'(none)'} → ${next.description||'(none)'}`,breaking:false});
    if(JSON.stringify(old.annotations||{})!==JSON.stringify(next.annotations||{})) changes.push({tool:name||'',kind:'annotations',detail:'Annotations changed',breaking:false});
  }
  for(const [name] of b) if(!a.has(name)) changes.push({tool:name||'',kind:'added',detail:'Tool added',breaking:false});
  return changes;
}
