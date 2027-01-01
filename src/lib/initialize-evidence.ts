import type { Frame } from './analysis';

// Only published handshake-era labels. This is not a negotiated-version
// resolver or a list of supported versions of any observed implementation.
export const legacyInitializeVersions=['2024-10-07','2024-11-05','2025-03-26','2025-06-18','2025-11-25'] as const;
type VersionLabel=typeof legacyInitializeVersions[number];
type VersionKind=VersionLabel|'unrecognized'|'missing'|'malformed';
type VersionCounts=Record<VersionKind,number>;
type InitializeFrame=Pick<Frame,'ordinal'|'method'|'status'|'request'|'response'>;
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const own=(v:Record<string,unknown>,key:string)=>Object.hasOwn(v,key);
const counts=():VersionCounts=>({'2024-10-07':0,'2024-11-05':0,'2025-03-26':0,'2025-06-18':0,'2025-11-25':0,unrecognized:0,missing:0,malformed:0});
const recognized=(v:unknown):v is VersionLabel=>typeof v==='string'&&legacyInitializeVersions.some(x=>x===v);
function field(envelope:Record<string,unknown>,container:'params'|'result'):VersionKind{
 if(!own(envelope,container))return 'missing';
 const value=envelope[container];
 if(!record(value))return 'malformed';
 if(!own(value,'protocolVersion'))return 'missing';
 const version=value.protocolVersion;
 return recognized(version)?version:typeof version==='string'&&version.trim()? 'unrecognized':'malformed';
}
export type InitializeEvidence={
 retainedRequests:number;oneWayRecords:number;matchedResults:number;rpcErrors:number;
 pending:number;ambiguous:number;invalidOrOther:number;
 offered:VersionCounts;returned:VersionCounts;
 sameRecognized:number;differentRecognized:number;indeterminate:number;
};
/** Project a single capture's already-correlated retained frames. No re-pairing
 * by IDs, cross-capture/session attribution, raw strings or source identities. */
export function summarizeInitializeEvidence(frames:readonly InitializeFrame[]):InitializeEvidence|null{
 if(frames.length>1000)return null;
 const out:InitializeEvidence={retainedRequests:0,oneWayRecords:0,matchedResults:0,rpcErrors:0,pending:0,ambiguous:0,invalidOrOther:0,offered:counts(),returned:counts(),sameRecognized:0,differentRecognized:0,indeterminate:0};
 const seen=new Set<number>();
 for(const f of frames){
  if(!Number.isInteger(f.ordinal)||f.ordinal<0||f.ordinal>=1000||seen.has(f.ordinal))return null;
  seen.add(f.ordinal);
  if(f.method!=='initialize')continue;
  if(f.status==='notification'){out.oneWayRecords++;continue;}
  out.retainedRequests++;
  if(f.status==='pending'){out.pending++;continue;}
  if(f.status==='ambiguous'){out.ambiguous++;continue;}
  if(f.status==='error'){out.rpcErrors++;continue;}
  const req=f.request,reply=f.response;
  if(f.status!=='ok'||!record(req)||req.jsonrpc!=='2.0'||req.method!=='initialize'||!own(req,'id')||!record(reply)||reply.jsonrpc!=='2.0'||!own(reply,'id')||!own(reply,'result')||own(reply,'error')||own(reply,'method')){
   out.invalidOrOther++;continue;
  }
  out.matchedResults++;
  const offered=field(req,'params'),returned=field(reply,'result');
  out.offered[offered]++;out.returned[returned]++;
  if(recognized(offered)&&recognized(returned)){if(offered===returned)out.sameRecognized++;else out.differentRecognized++;}
  else out.indeterminate++;
 }
 return out;
}
