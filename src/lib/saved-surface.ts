import {redact,type SurfaceCoverage,type Tool} from './analysis.ts';

export type SavedSurfaceProvenance={format:'mcporter';server:string;initiator:'send'|'recv';sessionContinuity:'unknown';lifecycleCount:number};
export type SavedSurface={
  kind:'saved-capture-surface';
  origin:'supplied-artifact';
  name:string;
  createdAt:string;
  surface:Tool[];
  surfaceObserved:true;
  surfaceCoverage:SurfaceCoverage;
  frameCoverage:'all-retained'|'partial-retained';
  frameCount:number;
  retainedFrameCount:number;
  provenance?:SavedSurfaceProvenance;
};

const invalid=():never=>{throw Error('Invalid saved capture surface artifact.');};
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const has=(v:Record<string,unknown>,k:string)=>Object.hasOwn(v,k);
const integer=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
const timestamp=(v:unknown):v is string=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const boundedArray=(v:unknown,max:number):v is unknown[]=>Array.isArray(v)&&v.length<=max;
const frameStatuses=new Set(['ok','error','tool error','pending','ambiguous','invalid','notification']);
const matchedStatuses=new Set(['ok','error','tool error']);

// The caller must enforce the raw UTF-8 input byte limit before JSON.parse.
// Also guard the parsed value itself and projected output. No input text is
// included in errors; these are structural bounds, not provenance verification.
function bound(value:unknown){
 const stack:Array<[unknown,number]>=[[value,0]];let nodes=0;
 while(stack.length){
  const [v,depth]=stack.pop()!;
  if(++nodes>50000||depth>32)invalid();
  if(v===null||typeof v==='boolean'||typeof v==='string')continue;
  if(typeof v==='number'){if(!Number.isFinite(v))invalid();continue;}
  if(!Array.isArray(v)&&!object(v))invalid();
  const children=Object.values(v as Record<string,unknown>);if(children.length>2000)invalid();
  for(const child of children)stack.push([child,depth+1]);
 }
 if(new TextEncoder().encode(JSON.stringify(value)).length>1_048_576)invalid();
}
function projectProvenance(value:unknown):SavedSurfaceProvenance{
 if(!object(value))return invalid();
 const p=value;
 if(p.format!=='mcporter'||typeof p.server!=='string'||!/^server-[1-9][0-9]{0,3}$/.test(p.server)||Number(p.server.slice(7))>1000||
    (p.initiator!=='send'&&p.initiator!=='recv')||p.sessionContinuity!=='unknown'||!integer(p.lifecycleCount,1000))return invalid();
 return {format:'mcporter',server:p.server,initiator:p.initiator,sessionContinuity:'unknown',lifecycleCount:p.lifecycleCount};
}
function projectTool(value:unknown):Tool{
 if(!object(value))return invalid();
 if(has(value,'name')&&typeof value.name!=='string')return invalid();
 if(has(value,'description')&&typeof value.description!=='string')return invalid();
 // Keep just the fields that the surface comparator actually consumes. Tool
 // metadata and external/report payloads cannot become live review state.
 const selected:Record<string,unknown>={};
 for(const field of ['name','description','inputSchema','outputSchema','annotations'])if(has(value,field))selected[field]=value[field];
 return redact(selected) as Tool;
}
function validateFrames(frames:unknown[],frameCount:number){
 const ordinals=new Set<number>();
 for(const value of frames){
  if(!object(value))invalid();
  const f=value as Record<string,unknown>;
  if(!integer(f.ordinal,frameCount-1)||ordinals.has(f.ordinal)||!text(f.rpcId,1_048_576)||!text(f.method,1_048_576)||!f.method||!text(f.toolName,1_048_576)||
     !text(f.status,32)||!frameStatuses.has(f.status)||!(f.durationMs===null||typeof f.durationMs==='number'&&Number.isFinite(f.durationMs)&&f.durationMs>=0)||
     typeof f.timestamp!=='string'||(f.timestamp!==''&&!Number.isFinite(Date.parse(f.timestamp)))||!object(f.request)||!(f.response===null||object(f.response)))invalid();
  if(matchedStatuses.has(f.status as string)!==(f.response!==null))invalid();
  if(!matchedStatuses.has(f.status as string)&&f.durationMs!==null)invalid();
  ordinals.add(f.ordinal as number);
 }
}

/**
 * Project just the supplied, redacted surface for a static comparison. Never
 * reconstruct RPC pairing, trust reported findings/metrics, or infer original
 * completeness/authenticity from an artifact's name, timestamp or hashes.
 */
export function projectSavedSurface(value:unknown):SavedSurface{
 bound(value);
 if(!object(value)||value.format!=='mcpscope/capture-1'||!object(value.capture))return invalid();
 const c=value.capture;
 if(!text(c.name,160)||!c.name.trim()||!timestamp(c.createdAt)||!integer(c.frameCount,1000)||c.surfaceObserved!==true||
    (c.surfaceCoverage!=='observed'&&c.surfaceCoverage!=='pagination-observed'&&c.surfaceCoverage!=='unknown')||!boundedArray(c.tools,1000)||
    !boundedArray(value.frames,1000)||value.frames.length>c.frameCount||typeof value.partial!=='boolean'||
    (value.frameCoverage!=='all-retained'&&value.frameCoverage!=='partial-retained'))return invalid();
 const partial=value.frames.length<c.frameCount;
 if(value.partial!==partial||value.frameCoverage!==(partial?'partial-retained':'all-retained'))return invalid();
 validateFrames(value.frames,c.frameCount);
 const surface=c.tools.map(projectTool);
 const provenance=has(c,'provenance')?projectProvenance(c.provenance):undefined;
 const projected:SavedSurface={kind:'saved-capture-surface',origin:'supplied-artifact',name:String(redact(c.name)).slice(0,160),createdAt:c.createdAt,
  surface,surfaceObserved:true,surfaceCoverage:c.surfaceCoverage,frameCoverage:value.frameCoverage,frameCount:c.frameCount,retainedFrameCount:value.frames.length,
  ...(provenance?{provenance}:{})};
 bound(projected);
 return projected;
}
