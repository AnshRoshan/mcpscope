import {redact} from './analysis.ts';

// Offline-only normalization for the documented MCPorter record/replay NDJSON
// format. A recorded server name is not a connection or session identifier.
// https://github.com/openclaw/mcporter/blob/main/docs/record-replay.md#file-format
export type RecordedDirection='send'|'recv';
export type RecordedCorrelation={key:string;idType:'number'|'string'};
export type RecordedRpc={
  line:number;
  direction:RecordedDirection;
  kind:'request'|'response'|'notification';
  timestamp:string;
  lifecycleObservations:number;
  catalogChangeObservations:number;
  correlation:RecordedCorrelation|null;
  // Opaque equality witness, only applicable if downstream confirms tools/list.
  catalogIdentity:string|null;
  message:unknown;
};
export type RecordedScope={server:string;initiator:RecordedDirection;records:RecordedRpc[]};
export type RecordedLifecycle={line:number;server:string;timestamp:string};
export type McporterRecording={format:'mcporter/normalized-1';sessionContinuity:'unknown';scopes:RecordedScope[];lifecycle:RecordedLifecycle[]};

type RecordValue=Record<string,unknown>;
const object=(value:unknown):value is RecordValue=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const has=(value:RecordValue,key:string)=>Object.hasOwn(value,key);
const fail=(line:number,reason:string):never=>{throw Error(`MCPorter line ${line}: ${reason}`);};
const validId=(id:unknown):id is string|number=>typeof id==='string'||typeof id==='number'&&Number.isSafeInteger(id);
const opposite=(dir:RecordedDirection):RecordedDirection=>dir==='send'?'recv':'send';
function validTimestamp(value:unknown):value is string{
  if(typeof value!=='string'||value.length>40)return false;
  const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if(!parts)return false;
  const [year,month,day,hour,minute,second]=parts.slice(1).map(Number);
  const leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return month>=1&&month<=12&&day>=1&&day<=days[month-1]&&hour<=23&&minute<=59&&second<=59&&Number.isFinite(Date.parse(value));
}

// This module deliberately does not detect format automatically, pair requests,
// infer sessions from lifecycle, or replay. Downstream pairing must use each
// scope independently and keep repeated outstanding correlation keys ambiguous.
// Only explicit recorder envelopes are accepted; generic import is a separate path.
export function normalizeMcporterRecording(input:string):McporterRecording{
  if(new TextEncoder().encode(input).length>1_048_576)throw Error('MCPorter recording exceeds 1 MiB.');
  const lines=input.split(/\r?\n/);
  // Allow a normal terminating newline without consuming a record allowance.
  if(lines.at(-1)==='')lines.pop();
  if(lines.length>1000)throw Error('MCPorter recording exceeds 1,000 lines.');
  const servers=new Map<string,string>();
  const scopes=new Map<string,{scope:RecordedScope;ids:Map<string,string>;catalogs:Map<string,string>}>();
  const lifecycle:RecordedLifecycle[]=[];
  const lifecycleCounts=new Map<string,number>();
  const catalogChanges=new Map<string,number>();
  let count=0,observations=0;
  for(const [index,text] of lines.entries()){
    if(!text.trim())continue;
    const line=index+1;observations++;
    let raw:unknown;
    try{raw=JSON.parse(text);}catch{fail(line,'invalid JSON.');}
    // Apply a total structural budget across all input records before redaction.
    const stack:Array<[unknown,number]>=[[raw,0]];
    while(stack.length){
      const [value,depth]=stack.pop()!;
      if(++count>50000||depth>32)fail(line,'input structure exceeds review limits.');
      if(value!==null&&typeof value==='object'){
        const fields=Object.values(value);if(fields.length>2000)fail(line,'input contains too many child fields.');
        for(const child of fields)stack.push([child,depth+1]);
      }
    }
    if(!object(raw)||!object(raw._meta))fail(line,'explicit recorder metadata is required.');
    const envelope=raw as RecordValue;
    const meta=envelope._meta as RecordValue;
    const direction=meta.dir;
    if(direction!=='send'&&direction!=='recv'&&direction!=='lifecycle')fail(line,'invalid recorded direction.');
    const recordedServer=meta.server;
    if(typeof recordedServer!=='string'||!recordedServer.trim()||recordedServer.length>256)fail(line,'invalid recorded server label.');
    if(!validTimestamp(meta.ts))fail(line,'invalid recorded timestamp.');
    const timestamp=meta.ts as string;
    // Keep exact server identity for partitioning in this invocation, never use
    // the raw label as retained metadata. Different labels that mask identically
    // must remain different scopes.
    const serverLabel=recordedServer as string;
    let server=servers.get(serverLabel);
    if(!server){server=`server-${servers.size+1}`;servers.set(serverLabel,server);}
    if(direction==='lifecycle'){
      // Recorder docs expose no per-connection ID or reliable session boundaries.
      // Do not retain arbitrary event payloads or reset pending state.
      lifecycle.push({line,server,timestamp});lifecycleCounts.set(server,(lifecycleCounts.get(server)||0)+1);continue;
    }
    const dir=direction as RecordedDirection;
    if(envelope.jsonrpc!=='2.0')fail(line,'expected a JSON-RPC 2.0 envelope.');
    const presentId=has(envelope,'id'),presentMethod=has(envelope,'method'),presentResult=has(envelope,'result'),presentError=has(envelope,'error');
    let kind:RecordedRpc['kind'];
    if(presentMethod){
      if(typeof envelope.method!=='string'||!envelope.method||presentResult||presentError||(has(envelope,'params')&&(!envelope.params||typeof envelope.params!=='object')))fail(line,'malformed request or notification.');
      if(presentId&&!validId(envelope.id))fail(line,'invalid request id.');
      kind=presentId?'request':'notification';
    }else{
      if(!presentId||!validId(envelope.id)||presentResult===presentError||has(envelope,'params'))fail(line,'malformed response.');
      if(presentError&&(!object(envelope.error)||typeof envelope.error.code!=='number'||!Number.isSafeInteger(envelope.error.code)||typeof envelope.error.message!=='string'))fail(line,'malformed response error.');
      kind='response';
    }
    if(kind==='notification'&&envelope.method==='notifications/tools/list_changed'){
      const servingKey=server+':'+dir;
      catalogChanges.set(servingKey,(catalogChanges.get(servingKey)||0)+1);
    }
    const initiator=kind==='response'?opposite(dir):dir;
    const scopeKey=`${server}:${initiator}`;
    let group=scopes.get(scopeKey);
    if(!group){group={scope:{server,initiator,records:[]},ids:new Map(),catalogs:new Map()};scopes.set(scopeKey,group);}
    let correlation:RecordedCorrelation|null=null;
    if(presentId){
      const id=envelope.id as string|number;
      const idType=typeof id==='number'?'number':'string';
      const rawKey=JSON.stringify([idType,id]);
      let key=group.ids.get(rawKey);
      if(!key){key=`${scopeKey}:id-${group.ids.size+1}`;group.ids.set(rawKey,key);}
      correlation={key,idType};
    }
    let catalogIdentity:string|null=null;
    const catalog=kind==='response'&&object(envelope.result)&&Array.isArray(envelope.result.tools)?envelope.result.tools:null;
    if(catalog){
      let lossyNumber=false;
      const rawIdentity=JSON.stringify(catalog,(_key,value)=>{
        if(typeof value==='number'&&(!Number.isFinite(value)||Object.is(value,-0)||Number.isInteger(value)&&!Number.isSafeInteger(value)))lossyNumber=true;
        return value;
      });
      if(!lossyNumber){
        catalogIdentity=group.catalogs.get(rawIdentity)??`catalog-${group.catalogs.size+1}`;
        group.catalogs.set(rawIdentity,catalogIdentity);
      }
    }
    // Strip only the explicit recorder wrapper, not nested protocol metadata.
    // Retain the actual redacted JSON-RPC data separately from opaque partition
    // keys. Pattern masking is intentionally incomplete; review before sharing.
    const {_meta:_,...message}=envelope;
    group.scope.records.push({line,direction:dir,kind,timestamp,lifecycleObservations:lifecycleCounts.get(server)||0,catalogChangeObservations:catalogChanges.get(server+':'+opposite(initiator))||0,correlation,catalogIdentity,message:redact(message)});
  }
  if(!observations)throw Error('MCPorter recording contains no observations.');
  return {format:'mcporter/normalized-1',sessionContinuity:'unknown',scopes:[...scopes.values()].map(({scope})=>scope),lifecycle};
}
