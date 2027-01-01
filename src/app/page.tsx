'use client';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Activity,ArrowDownToLine,ArrowRight,Braces,Check,ChevronDown,ChevronRight,Clock3,Copy,FileJson2,Filter,GitCompareArrows,Info,Layers3,Menu,MoreHorizontal,Pin,Plus,Search,Settings2,ShieldAlert,Trash2,Upload, X} from 'lucide-react';
import {compareSurfaces} from '../lib/surface';
import TrafficControls from './traffic-controls';
import {defaultTrafficFacets,trafficChoices,trafficView,type TrafficFacets} from '../lib/traffic-view';
import type { Frame,Tool,Violation,ResultIssue,SurfaceCoverage } from '../lib/analysis';
import ConfigReview from './config-review';
import {SchemaEvidencePanel} from './schema-evidence-panel';
import {projectInputEvidence,type CallSchemaEvidence} from '../lib/schema-evidence-view';
import {exampleCapture} from '../lib/examples';
import {inventoryTutorialCapture,inventoryTutorialName} from '../lib/inventory-tutorial';
import {summarizeToolMetrics} from '../lib/metrics';
import {hasMaskedMarker} from '../lib/redaction.mjs';
import {CaptureTimingComparison} from './capture-timing-comparison';
import {renderCaptureHandoff,captureHandoffFilename} from '../lib/capture-handoff';

type CaptureFormat='generic'|'mcporter';
type ScopeProvenance={format:'mcporter';server:string;initiator:'send'|'recv';sessionContinuity:'unknown';lifecycleCount:number};
type Capture={id:string;schemaEvidence?:CallSchemaEvidence[];provenance?:ScopeProvenance;name:string;createdAt:string;frameCount:number;tools:Tool[];anomalies:string[];surfaceObserved:boolean;surfaceCoverage:SurfaceCoverage;inspection:{violations:Violation[];findings:{tool:string;severity:string;rule:string;reason:string}[]};resultIssues:ResultIssue[]};
type StoredFrame={id:string;captureId:string;data:Frame};
type Snapshot={id:string;provenance?:ScopeProvenance;captureId:string|null;origin?:'supplied-artifact';frameCoverage?:'all-retained'|'partial-retained';frameCount?:number;retainedFrameCount?:number;label:string;fingerprint:string;surface:Tool[];surfaceObserved:boolean;surfaceCoverage:SurfaceCoverage;createdAt:string};
type Data={captures:Capture[];frames:StoredFrame[];snapshots:Snapshot[]};
type Tab='Config review'|'Traffic'|'Tools'|'Metrics'|'Diff'|'Security'|'Settings';
const nav: {tab:Tab;icon:typeof Activity}[]=[{tab:'Config review',icon:ShieldAlert},{tab:'Traffic',icon:Activity},{tab:'Tools',icon:Braces},{tab:'Metrics',icon:Activity},{tab:'Diff',icon:GitCompareArrows},{tab:'Security',icon:ShieldAlert},{tab:'Settings',icon:Settings2}];
const date=(v:string)=>new Date(v).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const pretty=(v:unknown)=>JSON.stringify(v,null,2);
const bytes=(v:unknown)=>new Blob([JSON.stringify(v||'')]).size;
const workspaceBytes=8*1024*1024;
const savedSurfaceBytes=1024*1024;
const scopeDescription=(p:ScopeProvenance)=>`MCPorter · ${p.server} · initiator ${p.initiator}${p.initiator==='recv'?' (may be client-served tools)':''} · session continuity unknown · ${p.lifecycleCount} lifecycle entries`;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const fields=(v:unknown,keys:string[])=>object(v)&&keys.every(k=>typeof v[k]==='string');
const finiteCount=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=max;
type SavedSurface={kind:'saved-capture-surface';origin:'supplied-artifact';name:string;createdAt:string;surface:Tool[];surfaceObserved:true;surfaceCoverage:SurfaceCoverage;frameCoverage:'all-retained'|'partial-retained';frameCount:number;retainedFrameCount:number;provenance?:ScopeProvenance};
function savedSurfaceProjection(value:unknown):SavedSurface{
 const fail=()=>{throw Error('Invalid saved-surface response; no snapshot was loaded.');};
 const keys=['kind','origin','name','createdAt','surface','surfaceObserved','surfaceCoverage','frameCoverage','frameCount','retainedFrameCount'];
 if(!object(value)||!keys.every(k=>Object.hasOwn(value,k))||Object.keys(value).some(k=>!keys.includes(k)&&k!=='provenance'))return fail();
 if(value.kind!=='saved-capture-surface'||value.origin!=='supplied-artifact'||typeof value.name!=='string'||!value.name.trim()||value.name.length>160||typeof value.createdAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.createdAt)||!Number.isFinite(Date.parse(value.createdAt))||new Date(value.createdAt).toISOString()!==value.createdAt)return fail();
 if(value.surfaceObserved!==true||typeof value.surfaceCoverage!=='string'||!['observed','pagination-observed','unknown'].includes(value.surfaceCoverage)||!Array.isArray(value.surface)||value.surface.length>1000||!value.surface.every(t=>object(t)&&(t.name===undefined||typeof t.name==='string')&&(t.description===undefined||typeof t.description==='string')))return fail();
 if(!finiteCount(value.frameCount,1000)||!finiteCount(value.retainedFrameCount,value.frameCount)||(value.frameCoverage!=='all-retained'&&value.frameCoverage!=='partial-retained')||(value.frameCoverage==='all-retained'?value.retainedFrameCount!==value.frameCount:value.retainedFrameCount>=value.frameCount))return fail();
 const pending:[unknown,number][]=[[value.surface,0]];let items=0;
 while(pending.length){const [node,depth]=pending.pop()!;if(++items>50000||depth>32)return fail();if(node&&typeof node==='object'){const values=Object.values(node);if(values.length>2000)return fail();for(const child of values)pending.push([child,depth+1]);}}
 let provenance:ScopeProvenance|undefined;
 if(Object.hasOwn(value,'provenance')){
  const p=value.provenance;
  if(!object(p)||Object.keys(p).length!==5||p.format!=='mcporter'||typeof p.server!=='string'||!/^server-[1-9][0-9]{0,3}$/.test(p.server)||(p.initiator!=='send'&&p.initiator!=='recv')||p.sessionContinuity!=='unknown'||!finiteCount(p.lifecycleCount,1000))return fail();
  provenance={format:'mcporter',server:p.server,initiator:p.initiator,sessionContinuity:'unknown',lifecycleCount:p.lifecycleCount};
 }
 return {kind:'saved-capture-surface',origin:'supplied-artifact',name:value.name,createdAt:value.createdAt,surface:value.surface as Tool[],surfaceObserved:true,surfaceCoverage:value.surfaceCoverage as SurfaceCoverage,frameCoverage:value.frameCoverage,frameCount:value.frameCount,retainedFrameCount:value.retainedFrameCount,...(provenance?{provenance}:{})};
}
async function boundedSavedSurfaceResponse(response:Response):Promise<unknown>{
 if(!response.body)throw Error('Saved-surface response was empty.');
 const reader=response.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{
  while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>savedSurfaceBytes)throw Error('Saved-surface response exceeds 1 MiB.');text+=decoder.decode(next.value,{stream:true});}
  text+=decoder.decode();
 }catch(e){void reader.cancel().catch(()=>{});if(size>savedSurfaceBytes)throw e;throw Error('Saved-surface response could not be read safely.');}finally{reader.releaseLock();}
 try{return JSON.parse(text);}catch{throw Error('Invalid saved-surface response; no snapshot was loaded.');}
}
type ScopedPayload=Omit<Capture,'id'|'createdAt'|'frameCount'|'provenance'>&{frames:Frame[];provenance:ScopeProvenance};
function scopedCaptures(payload:unknown):ScopedPayload[]{
 const fail=()=>{throw Error('Invalid MCPorter scope response; no captures were imported.');};
 if(!object(payload)||payload.kind!=='mcporter-scopes'||!Array.isArray(payload.captures)||payload.captures.length<1)return fail();
 if(payload.captures.length>10)throw Error('Workspace limit: this import would exceed 10 captures. No captures were imported.');
 const seen=new Set<string>();let count=0,toolsTotal=0;const result:ScopedPayload[]=[];
 for(const value of payload.captures){
  if(!object(value))return fail();
  const p=value.provenance;
  if(!object(p)||p.format!=='mcporter'||typeof p.server!=='string'||!/^server-[1-9][0-9]{0,3}$/.test(p.server)||(p.initiator!=='send'&&p.initiator!=='recv')||p.sessionContinuity!=='unknown'||!finiteCount(p.lifecycleCount,1000))return fail();
  const key=p.server+':'+p.initiator;if(seen.has(key))return fail();seen.add(key);
  if(typeof value.name!=='string'||!value.name.trim()||value.name.length>160||!Array.isArray(value.frames)||!Array.isArray(value.tools)||value.tools.length>1000||!Array.isArray(value.anomalies)||!value.anomalies.every(a=>typeof a==='string')||typeof value.surfaceObserved!=='boolean'||typeof value.surfaceCoverage!=='string'||!['observed','pagination-observed','unknown'].includes(value.surfaceCoverage))return fail();
  count+=value.frames.length;toolsTotal+=value.tools.length;if(count>1000||toolsTotal>1000)return fail();
  if(!value.surfaceObserved&&value.tools.length)return fail();
  const frameOrdinals=new Set<number>();
  for(const f of value.frames){
   if(!object(f)||!finiteCount(f.ordinal,999)||frameOrdinals.has(f.ordinal)||!fields(f,['rpcId','method','toolName','status','timestamp'])||!(f.durationMs===null||typeof f.durationMs==='number'&&Number.isFinite(f.durationMs)&&f.durationMs>=0)||!Object.hasOwn(f,'request')||!Object.hasOwn(f,'response'))return fail();
   frameOrdinals.add(f.ordinal);
  }
  if(!value.tools.every(t=>object(t)&&(t.name===undefined||typeof t.name==='string')&&(t.description===undefined||typeof t.description==='string')))return fail();
  const inspection=value.inspection;
  if(!object(inspection)||!Array.isArray(inspection.violations)||!inspection.violations.every(v=>fields(v,['tool','path','rule','message']))||!Array.isArray(inspection.findings)||!inspection.findings.every(v=>fields(v,['tool','severity','rule','reason']))||!Array.isArray(value.resultIssues)||!value.resultIssues.every(v=>object(v)&&finiteCount(v.ordinal,999)&&frameOrdinals.has(v.ordinal)&&fields(v,['tool','path','message'])))return fail();
  result.push({schemaEvidence:projectInputEvidence(value.inputReviews,value.frames as Frame[]),name:value.name,frames:value.frames as Frame[],tools:value.tools as Tool[],anomalies:value.anomalies as string[],surfaceObserved:value.surfaceObserved,surfaceCoverage:value.surfaceCoverage as SurfaceCoverage,inspection:inspection as Capture['inspection'],resultIssues:value.resultIssues as ResultIssue[],provenance:{format:'mcporter',server:p.server,initiator:p.initiator,sessionContinuity:'unknown',lifecycleCount:p.lifecycleCount}});
 }
 return result;
}
async function boundedScopeResponse(response:Response):Promise<unknown>{
 if(!response.body)throw Error('MCPorter response was empty.');
 const reader=response.body.getReader();const decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{
  while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>workspaceBytes)throw Error('MCPorter response exceeds 8 MiB; split the recording before importing.');text+=decoder.decode(next.value,{stream:true});}
  text+=decoder.decode();
 }catch(e){void reader.cancel().catch(()=>{});if(size>workspaceBytes)throw e;throw Error('MCPorter response could not be read safely.');}finally{reader.releaseLock();}
 try{return JSON.parse(text);}catch{throw Error('Invalid MCPorter scope response; no captures were imported.');}
}

// Native modal semantics keep the background inert and keyboard focus inside.
function ModalLayer({label,className,onDismiss,children}:{label:string;className:string;onDismiss:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useLayoutEffect(()=>{
  const dialog=ref.current!;
  const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
  dialog.showModal();
  const initial=dialog.querySelector<HTMLElement>('[data-initial-focus]');
  initial?.focus({preventScroll:true});
  return ()=>{
   dialog.close();
   // Explicitly restore the opener when it remains; successful imports can replace the original button.
   if(opener?.isConnected&&opener.getClientRects().length)opener.focus({preventScroll:true});
   requestAnimationFrame(()=>{
    if(document.activeElement===document.body&&!document.querySelector('dialog[open]')){
     const heading=Array.from(document.querySelectorAll<HTMLElement>('main h1')).find(h=>h.getClientRects().length);
     heading?.focus({preventScroll:true});
    }
   });
  };
 },[]);
 return <dialog ref={ref} className={className} aria-label={label} onCancel={e=>{e.preventDefault();onDismiss();}} onClick={e=>{if(e.target===e.currentTarget)onDismiss();}}>{children}</dialog>;
}

export default function HomePage(){
 const [data,setData]=useState<Data>({captures:[],frames:[],snapshots:[]});const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const [copyFeedback,setCopyFeedback]=useState<{key:string;ok:boolean}|null>(null);const copyGeneration=useRef(0);
 async function copyText(key:string,value:string){
  const generation=++copyGeneration.current;setCopyFeedback(null);
  try{await navigator.clipboard.writeText(value);if(generation===copyGeneration.current)setCopyFeedback({key,ok:true});}
  catch{if(generation===copyGeneration.current)setCopyFeedback({key,ok:false});}
 }
 const [handoff,setHandoff]=useState<{html:string,text:string}|null>(null);const [handoffError,setHandoffError]=useState('');
 const [captureId,setCaptureId]=useState('');const [tab,setTab]=useState<Tab>('Config review');const [selected,setSelected]=useState<string|null>(null);const [filter,setFilter]=useState('');const [importOpen,setImportOpen]=useState(false);const [exportOpen,setExportOpen]=useState(false);const [mobileNav,setMobileNav]=useState(false);const [isMobile,setIsMobile]=useState(()=>window.matchMedia('(max-width:680px)').matches);const [name,setName]=useState('');const [importFormat,setImportFormat]=useState<CaptureFormat>('generic');const [text,setText]=useState('');const [label,setLabel]=useState('');const [busy,setBusy]=useState(false);const [diffA,setDiffA]=useState('');const [diffB,setDiffB]=useState('');const [detailTab,setDetailTab]=useState<'Summary'|'Request'|'Response'>('Summary');const searchRef=useRef<HTMLInputElement>(null);const draftGeneration=useRef(0);const mutationActive=useRef(false);
 const savedSurfaceFileRef=useRef<HTMLInputElement>(null);
 const savedSurfaceFocusPending=useRef(false);const [savedSurfaceCompletion,setSavedSurfaceCompletion]=useState(0);
 useLayoutEffect(()=>{
  if(busy||!savedSurfaceFocusPending.current)return;
  savedSurfaceFocusPending.current=false;
  const input=savedSurfaceFileRef.current;
  if(input&&!input.disabled&&input.getClientRects().length&&document.activeElement===document.body&&!input.closest('[inert]')&&!document.querySelector('dialog[open]'))input.focus({preventScroll:true});
 },[busy,savedSurfaceCompletion]);
 const menuRef=useRef<HTMLButtonElement>(null);const navRef=useRef<HTMLDivElement>(null);const navCloseRef=useRef<HTMLButtonElement>(null);const navHadFocus=useRef(false);
 const mobileDrawer=mobileNav&&isMobile;
 useEffect(()=>{
  const media=window.matchMedia('(max-width:680px)');
  const sync=()=>{setIsMobile(media.matches);if(!media.matches)setMobileNav(false);};
  sync();media.addEventListener('change',sync);return()=>media.removeEventListener('change',sync);
 },[]);
 useLayoutEffect(()=>{
  if(mobileDrawer){navHadFocus.current=true;navCloseRef.current?.focus({preventScroll:true});}
  else if(navHadFocus.current){
   navHadFocus.current=false;
   if(isMobile&&!document.querySelector('dialog[open]'))menuRef.current?.focus({preventScroll:true});
   else if(!isMobile&&document.activeElement===document.body)navRef.current?.querySelector<HTMLElement>('.nav-item.active')?.focus({preventScroll:true});
  }
 },[mobileDrawer,isMobile]);
 const capture=data.captures.find(c=>c.id===captureId);const frames=useMemo(()=>data.frames.filter(f=>f.captureId===captureId).sort((a,b)=>a.data.ordinal-b.data.ordinal),[data.frames,captureId]);const [facetState,setFacetState]=useState<TrafficFacets>(defaultTrafficFacets);
 useLayoutEffect(()=>{setFacetState(defaultTrafficFacets);setFilter('');},[captureId]);
 const trafficOptions=useMemo(()=>trafficChoices(frames),[frames]);
 const visible=useMemo(()=>trafficView(frames,filter,facetState),[frames,filter,facetState]);
 const resetTraffic=()=>{setFilter('');setFacetState(defaultTrafficFacets);};
 const active=visible.find(f=>f.id===selected)||null;
 const inspection=capture?.inspection||{violations:[],findings:[]};
 const resultIssues=capture?.resultIssues||[];
 const isCatalogSkip=(issue:ResultIssue)=>issue.reason==='catalog-changed'||issue.reason==='catalog-ambiguous'||issue.reason==='catalog-unobserved';
 const outputReviewByOrdinal=useMemo(()=>{
   const map=new Map<number,boolean>();
   for(const issue of resultIssues)map.set(issue.ordinal,(map.get(issue.ordinal)??true)&&isCatalogSkip(issue));
   return map;
 },[resultIssues]);
 const captureSnaps=data.snapshots.filter(s=>s.captureId===captureId);const left=data.snapshots.find(s=>s.id===diffA);const right=data.snapshots.find(s=>s.id===diffB);const suppliedComparison=!!(left&&right&&(left.origin==='supplied-artifact'||right.origin==='supplied-artifact'));const uncertainIdentity=suppliedComparison||!!(left&&right&&left.captureId!==right.captureId&&(left.provenance||right.provenance));const uncertainSurface=!!(left&&right&&(left.surfaceCoverage!=='observed'||right.surfaceCoverage!=='observed'||uncertainIdentity));
 const comparisonScope=suppliedComparison?'User-supplied artifact evidence is unauthenticated. Whole-tool additions and removals are unconfirmed; structural differences in shared known names compare supplied or observed fields only, not server identity, completeness or compatibility.':uncertainIdentity?'Independent capture scopes: MCPorter server aliases and session continuity are not established across captures; differences are observations, not evidence of changes to the same server.':uncertainSurface?'Pagination or unknown coverage: a complete tool catalog is not established; additions and removals cannot be confirmed.':'Compared observed definitions only; absence does not prove the full catalog.';
 const changes=left&&right?compareSurfaces(left.surface,right.surface).map(change=>{
  if(!uncertainSurface)return change;
  if(change.kind==='removed')return {...change,kind:'not-observed-after',detail:'Not observed in after snapshot; removal unconfirmed.',breaking:false};
  if(change.kind==='added')return {...change,kind:'not-observed-before',detail:'Not observed in before snapshot; addition unconfirmed.',breaking:false};
  if(uncertainIdentity)return {...change,kind:change.kind==='ambiguous'?'ambiguous':'independent-observation',detail:change.kind==='ambiguous'?change.detail:`Unconfirmed independent observation: ${change.detail.replace(/[.]$/,'')}. Same-server change not established.`,breaking:false};
  return change;
 }):[];
 const diffKey=left&&right?`diff:${left.id}:${right.id}`:'';
 const diffMarkdown=left&&right?`# MCP surface diff: ${left.label} → ${right.label}\n\n${comparisonScope}\n\n${changes.map(c=>`- ${c.breaking?'[POTENTIALLY BREAKING] ':''}${c.tool}: ${c.detail}`).join('\n')}`:'';
 const payloadKey=active?`frame:${active.id}:${detailTab}`:'';
 const payloadText=active?pretty(detailTab==='Request'?active.data.request:active.data.response):'';
 const metrics=useMemo(()=>summarizeToolMetrics(frames.map(x=>x.data)),[frames]);
 const maskedCallsExcluded=frames.filter(({data:f})=>f.method==="tools/call"&&f.status!=="notification"&&hasMaskedMarker(f.toolName)).length;
 async function mutate(method:'POST'|'DELETE',body:Record<string,unknown>){
  if(mutationActive.current)return null;mutationActive.current=true;setBusy(true);setError('');
  try{
   if(method==='DELETE'){
    if(body.captureId){const remaining=data.captures.filter(c=>c.id!==body.captureId);setData({captures:remaining,frames:data.frames.filter(f=>f.captureId!==body.captureId),snapshots:data.snapshots.filter(s=>s.captureId!==body.captureId)});setCaptureId(remaining[0]?.id||'');}
    else {setData({captures:[],frames:[],snapshots:[]});setCaptureId('');}
    return {ok:true};
   }
   if(body.action==='import'){
    if(data.captures.length>=10)throw Error('Workspace limit reached: remove a capture before importing another.');
    const scoped=body.format==='mcporter';
    const r=await fetch('/api/capture',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:body.name,text:body.text,...(scoped?{format:'mcporter'}:{})})});
    const payload=scoped?await boundedScopeResponse(r):await r.json();
    if(!r.ok)throw Error(object(payload)&&typeof payload.error==='string'?payload.error:'Capture import failed.');
    const incoming=scoped?scopedCaptures(payload):[payload];
    if(data.captures.length+incoming.length>10)throw Error('Workspace limit: this import would exceed 10 captures. No captures were imported.');
    const newCaptures:Capture[]=[],newFrames:StoredFrame[]=[];
    for(const scope of incoming){
     const id=crypto.randomUUID();
     const cap:Capture={id,schemaEvidence:scoped?scope.schemaEvidence:projectInputEvidence(scope.inputReviews,scope.frames),name:scope.name,createdAt:new Date().toISOString(),frameCount:scope.frames.length,tools:scope.tools,anomalies:scope.anomalies,surfaceObserved:scope.surfaceObserved===true,surfaceCoverage:scope.surfaceCoverage==='observed'||scope.surfaceCoverage==='pagination-observed'?scope.surfaceCoverage:'unknown',inspection:scope.inspection,resultIssues:scope.resultIssues,...(scoped?{provenance:scope.provenance}:{})};
     newCaptures.push(cap);newFrames.push(...scope.frames.map((f:Frame)=>({id:crypto.randomUUID(),captureId:id,data:f})));
    }
    const next={captures:[...data.captures,...newCaptures],frames:[...data.frames,...newFrames],snapshots:data.snapshots};
    if(bytes(next)>workspaceBytes)throw Error('Workspace exceeds 8 MiB; remove captures before importing another.');
    setData(next);return {capture:newCaptures[0],imported:newFrames.length,tools:newCaptures.reduce((sum,cap)=>sum+cap.tools.length,0),scopes:newCaptures.length};
   }
   if(body.action==='saved-surface'){
    if(data.snapshots.length>=50)throw Error('Workspace limit: 50 snapshots.');
    const file=body.file;if(!(file instanceof File))throw Error('Choose a saved capture JSON file.');
    if(file.size>savedSurfaceBytes)throw Error('Saved capture surface exceeds 1 MiB.');
    let raw:ArrayBuffer;try{raw=await file.arrayBuffer();}catch{throw Error('Saved capture file could not be read.');}
    if(raw.byteLength>savedSurfaceBytes)throw Error('Saved capture surface exceeds 1 MiB.');
    try{new TextDecoder('utf-8',{fatal:true}).decode(raw);}catch{throw Error('Saved capture file is not valid UTF-8.');}
    const response=await fetch('/api/saved-surface',{method:'POST',headers:{'content-type':'application/json'},body:raw});
    const payload=await boundedSavedSurfaceResponse(response);
    if(!response.ok)throw Error(response.status===429?'A local review is already running. Retry shortly.':'Saved capture surface could not be loaded. Check format, coverage and limits.');
    const projection=savedSurfaceProjection(payload);
    const encoded=new TextEncoder().encode(JSON.stringify(projection.surface));
    const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))).map(n=>n.toString(16).padStart(2,'0')).join('');
    const snap:Snapshot={id:crypto.randomUUID(),captureId:null,origin:'supplied-artifact',label:projection.name,createdAt:projection.createdAt,surface:projection.surface,surfaceObserved:true,surfaceCoverage:projection.surfaceCoverage,frameCoverage:projection.frameCoverage,frameCount:projection.frameCount,retainedFrameCount:projection.retainedFrameCount,fingerprint,...(projection.provenance?{provenance:projection.provenance}:{})};
    const next={...data,snapshots:[...data.snapshots,snap]};
    if(bytes(next)>workspaceBytes)throw Error('Workspace exceeds 8 MiB; no saved surface was loaded.');
    setData(next);return {snapshot:snap};
   }
   if(body.action==='snapshot'){
    if(data.snapshots.length>=50)throw Error('Workspace limit: 50 snapshots.');
    const cap=data.captures.find(c=>c.id===body.captureId);if(!cap)throw Error('Capture not found.');
    if(!cap.surfaceObserved)throw Error('No tool catalog was observed in this capture.');
    const encoded=new TextEncoder().encode(JSON.stringify(cap.tools));
    const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))).map(n=>n.toString(16).padStart(2,'0')).join('');
    const snap:Snapshot={id:crypto.randomUUID(),captureId:cap.id,label:String(body.label||'Snapshot').slice(0,80),fingerprint:hex,surface:cap.tools,surfaceObserved:cap.surfaceObserved,surfaceCoverage:cap.surfaceCoverage,...(cap.provenance?{provenance:cap.provenance}:{}),createdAt:new Date().toISOString()};
    const next={...data,snapshots:[...data.snapshots,snap]};if(bytes(next)>8*1024*1024)throw Error('Workspace exceeds 8 MiB.');setData(next);return {ok:true};
   }
   throw Error('Unknown workspace action.');
  }catch(e){setError(e instanceof Error?e.message:'Request failed.');return null;}finally{mutationActive.current=false;setBusy(false);}
 }
 function resetImportDraft(){draftGeneration.current++;setName('');setText('');setImportFormat('generic');setError('');}
 function openCaptureImport(){if(mutationActive.current)return;resetImportDraft();setImportOpen(true);}
 function loadCaptureSample(sampleName:string,sampleText:string){if(busy||importFormat!=='generic')return;draftGeneration.current++;setName(sampleName);setText(sampleText);setError('');}
 function closeCaptureImport(){if(busy)return;resetImportDraft();setImportOpen(false);}
 async function readCaptureFile(file:File|undefined){if(!file)return;const generation=++draftGeneration.current;if(file.size>1_048_576){setError('File exceeds 1 MiB. Split it before importing.');return;}try{const bytes=await file.arrayBuffer();if(generation!==draftGeneration.current)return;let contents:string;try{contents=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{setError('File is not valid UTF-8. Save it as UTF-8 and try again.');return;}setText(contents);setName(previous=>previous||file.name.replace(/\.(jsonl?|txt)$/i,''));setError('');}catch{if(generation===draftGeneration.current)setError('Could not read this file. Try choosing it again.');}}
 async function importCapture(){draftGeneration.current++;if(new TextEncoder().encode(text).length>1_048_576){setError('Capture exceeds 1 MiB. Split it before importing.');return;}const out=await mutate('POST',{action:'import',name,text,format:importFormat});if(out?.capture){setCaptureId(out.capture.id);setSelected(null);if(importFormat==='mcporter')setFilter('');resetImportDraft();setImportOpen(false);setMobileNav(false);setTab('Traffic');setNotice(importFormat==='mcporter'?`Imported ${out.scopes} scoped captures: ${out.imported} frames and ${out.tools} tools.`:`Imported ${out.imported} frames and ${out.tools} tools.`);}}
 async function loadSavedSurface(file:File|undefined){
  if(!file||mutationActive.current)return;
  savedSurfaceFocusPending.current=true;
  const out=await mutate('POST',{action:'saved-surface',file});
  if(out?.snapshot)setNotice('Saved capture surface loaded as a user-supplied snapshot. Choose before and after; no traffic was imported.');
  setSavedSurfaceCompletion(n=>n+1);
 }
 async function pin(){if(!capture)return;const out=await mutate('POST',{action:'snapshot',captureId:capture.id,label:label.trim()||`${capture.name} · ${date(new Date().toISOString())}`});if(out){setLabel('');setTab('Diff');setNotice('Surface snapshot pinned. Import another version to compare.');}}
 async function deleteCapture(){if(mutationActive.current||!capture||!confirm(`Delete “${capture.name}” and its snapshots? This cannot be undone.`))return;const out=await mutate('DELETE',{captureId:capture.id});if(out){setSelected(null);setNotice('Capture deleted.');}}
 async function deleteAll(){if(mutationActive.current||!confirm('Delete every capture and snapshot in this browser workspace? This cannot be undone.'))return;const out=await mutate('DELETE',{});if(out){setCaptureId('');setSelected(null);setDiffA('');setDiffB('');setNotice('Workspace data deleted.');}}
 const exportObject=capture?{format:'mcpscope/capture-1',redaction:'automatic pattern matching; review before distribution',partial:frames.length<capture.frameCount,frameCoverage:frames.length<capture.frameCount?'partial-retained':'all-retained',inspection:capture.inspection,resultIssues:capture.resultIssues,metrics,metricsCoverage:{maskedCallsExcluded},capture:{name:capture.name,createdAt:capture.createdAt,frameCount:capture.frameCount,tools:capture.tools,anomalies:capture.anomalies,surfaceObserved:capture.surfaceObserved,surfaceCoverage:capture.surfaceCoverage,...(capture.provenance?{provenance:capture.provenance}:{})},frames:frames.map(f=>f.data)}:null;
 function openHandoff(){
  if(!capture)return;
  setHandoffError('');
  try{
   const html=renderCaptureHandoff(capture,frames.map(row=>row.data));
   // Parse only our fixed, count-only renderer output, never user HTML. This text
   // preview contains the document's visible text; no iframe or HTML injection.
   const doc=new DOMParser().parseFromString(html,'text/html');
   const text=Array.from(doc.querySelectorAll('main h1,main h2,main p,main dl>div,main li,main footer')).map(node=>{
    const term=node.querySelector('dt'),value=node.querySelector('dd');
    return term&&value?`${term.textContent}: ${value.textContent}`:(node.textContent||'').trim();
   }).join('\n\n');
   setExportOpen(false);setHandoff({html,text});
  }catch{setHandoffError('Could not prepare the count-only brief from this capture. The original export remains available.');}
 }
 function downloadHandoff(){
  if(!handoff)return;
  const url=URL.createObjectURL(new Blob([handoff.html],{type:'text/html;charset=utf-8'}));const anchor=document.createElement('a');anchor.href=url;anchor.download=captureHandoffFilename;anchor.click();URL.revokeObjectURL(url);
  setHandoff(null);setNotice('Count-only HTML downloaded. Open it locally to print or save as PDF; review before sharing.');
 }
 function download(){if(!exportObject)return;const blob=new Blob([pretty(exportObject)],{type:'application/json'});const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=`${capture?.name.replace(/[^a-z0-9_-]/gi,'-').toLowerCase()||'capture'}.redacted.json`;anchor.click();URL.revokeObjectURL(url);setExportOpen(false);setNotice('Redacted JSON downloaded. Review it before sharing.');}
 useEffect(()=>{function keys(e:KeyboardEvent){const target=e.target as HTMLElement;const typing=target.matches('input,textarea,select,button,a,summary,[contenteditable=true]');if(importOpen||exportOpen||handoff||(active&&tab==='Traffic'))return;if(mobileDrawer){if(e.key==='Escape'){e.preventDefault();setMobileNav(false);}return;}if(e.key==='Escape'){setSelected(null);setMobileNav(false);return;}if(typing||e.defaultPrevented)return;if(e.key==='/'){e.preventDefault();searchRef.current?.focus();}if(tab==='Traffic'&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();const i=visible.findIndex(f=>f.id===selected);const next=e.key==='ArrowDown'?Math.min(visible.length-1,i+1):Math.max(0,i-1);if(visible[next])setSelected(visible[next].id);}if(e.key==='Enter'&&tab==='Traffic'&&visible.length&&!selected)setSelected(visible[0].id);}window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);},[tab,visible,selected,importOpen,exportOpen,handoff,active,busy,mobileDrawer]);
 const diffPane=(<div className="content-panel"><div className="section-bar"><strong>Surface snapshots</strong><span>{data.snapshots.length} snapshots in workspace</span></div><div className="diff-controls"><div><label className="button config-file-label"><span>Load saved capture surface</span><input ref={savedSurfaceFileRef} className="config-file" type="file" aria-label="Load saved capture surface" aria-describedby="saved-surface-hint" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void loadSavedSurface(file);}}/></label><p className="panel-note" id="saved-surface-hint">Load a previously exported capture JSON (up to 1 MiB). Only an independent tool-surface snapshot is retained. The user-supplied artifact is unauthenticated; no frames, metrics or new capture analysis are loaded.</p></div>{capture&&<div><label htmlFor="snapshot-label">PIN CURRENT SURFACE</label><div className="input-action"><input id="snapshot-label" value={label} onChange={e=>setLabel(e.target.value)} placeholder="e.g. v1.2 · before upgrade" maxLength={80}/><button className="button" onClick={pin} disabled={busy||!capture.surfaceObserved}><Pin size={14}/> Pin snapshot</button></div></div>}<div className="compare-row"><div><label htmlFor="diff-a">BEFORE</label><select id="diff-a" value={diffA} onChange={e=>setDiffA(e.target.value)}><option value="">Select snapshot</option>{data.snapshots.map(s=><option key={s.id} value={s.id}>{s.label} · {date(s.createdAt)}{s.provenance?` (${s.provenance.server} · ${s.provenance.initiator}, unknown continuity)`:''}{s.surfaceCoverage!=='observed'?' (possibly incomplete)':''}{s.origin==='supplied-artifact'?' (user-supplied, unauthenticated)':''}</option>)}</select></div><ArrowRight size={18}/><div><label htmlFor="diff-b">AFTER</label><select id="diff-b" value={diffB} onChange={e=>setDiffB(e.target.value)}><option value="">Select snapshot</option>{data.snapshots.map(s=><option key={s.id} value={s.id}>{s.label} · {date(s.createdAt)}{s.provenance?` (${s.provenance.server} · ${s.provenance.initiator}, unknown continuity)`:''}{s.surfaceCoverage!=='observed'?' (possibly incomplete)':''}{s.origin==='supplied-artifact'?' (user-supplied, unauthenticated)':''}</option>)}</select></div></div>{(left||right)&&<div className="snapshot-selected-labels">{left&&<p aria-label="Before selected snapshot"><strong>Before:</strong> {left.label}</p>}{right&&<p aria-label="After selected snapshot"><strong>After:</strong> {right.label}</p>}</div>}</div>{left&&right?<div className="diff-results"><div className="section-bar"><strong>{changes.length} changes <span className="red">{changes.filter(c=>c.breaking).length} potentially breaking</span></strong><button className="text-button" onClick={()=>void copyText(diffKey,diffMarkdown)}><Copy size={14}/> Copy Markdown</button></div>{copyFeedback?.key===diffKey&&(copyFeedback.ok?<div role="status" className="notice">Diff copied as Markdown. Review before sharing.</div>:<><div role="alert" className="error-banner">Clipboard unavailable. Select and copy the Markdown manually.</div><textarea className="config-editor compact-editor" aria-label="Markdown diff for manual copying" readOnly value={diffMarkdown} onFocus={e=>e.currentTarget.select()}/></>)}<p className="heuristic-note">{comparisonScope} Breaking labels are static heuristics, not a compatibility guarantee. Masked tool names cannot establish identity or breaking status.</p>{([left,right] as Snapshot[]).map((snapshot,i)=>snapshot.origin==='supplied-artifact'?<p className="panel-note" key={i}>{i===0?'Before':'After'}: user-supplied, unauthenticated artifact · {snapshot.retainedFrameCount}/{snapshot.frameCount} reported retained frames ({snapshot.frameCoverage==='partial-retained'?'partial':'all retained'}); frames not imported.{snapshot.provenance?' '+scopeDescription(snapshot.provenance):''}</p>:null)}{changes.length?changes.map((c,i)=><div key={i} className="change-row"><span className={`change-mark ${c.breaking?'breaking':''}`}>{c.breaking?'!':c.kind==='added'?'+':'~'}</span><strong className="mono">{c.tool}</strong><span>{c.detail}</span><small>{c.kind}</small></div>):<div className="inline-empty compact"><Check size={20}/><strong>{suppliedComparison?'No differences in compared fields':'No structural changes found'}</strong><p>{suppliedComparison?'The compared fields agree; this does not establish server identity, completeness, or compatibility.':'These snapshots have the same compared surface fields.'}</p></div>}</div>:<div className="inline-empty"><GitCompareArrows size={20}/><strong>Choose two snapshots to compare</strong><p>Load saved capture surfaces, or pin an observed surface after importing a capture, then select before and after above.</p></div>}{captureSnaps.length>0&&<div className="snapshot-foot">Current capture: {captureSnaps.map(s=><span key={s.id}>{s.label} <code>{s.fingerprint.slice(0,8)}</code></span>)}</div>}</div>);
 return <div className="app-shell">
  <div id="workspace-navigation" ref={navRef} className={`sidebar ${mobileDrawer?'show':''}`} role={mobileDrawer?'dialog':'complementary'} aria-modal={mobileDrawer||undefined} aria-label={mobileDrawer?'Workspace navigation':undefined} onKeyDown={e=>{
   if(!mobileDrawer||e.key!=='Tab')return;
   const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),[tabindex="0"]')).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility==='visible');
   const first=buttons[0],last=buttons[buttons.length-1];
   if(e.shiftKey&&e.target===first&&last){e.preventDefault();last.focus();}
   else if(!e.shiftKey&&e.target===last&&first){e.preventDefault();first.focus();}
  }}>
   <div className="brand"><div className="brand-mark"><Activity size={19} strokeWidth={2.4}/></div><div><strong>MCPscope</strong><small>MCP ASSURANCE</small></div><button ref={navCloseRef} className="mobile-close icon-button" aria-label="Close navigation" onClick={()=>setMobileNav(false)}><X size={17}/></button></div>
   <div className="side-section-label">WORKSPACE <span>LOCAL REVIEW</span></div>
   <nav aria-label="Main navigation" className="nav-list">{nav.map(({tab:t,icon:Icon})=><button key={t} className={`nav-item ${tab===t?'active':''}`} aria-current={tab===t?'page':undefined} onClick={()=>{setTab(t);setMobileNav(false);setSelected(null);}}><Icon size={16}/><span>{t}</span>{t==='Traffic'&&<kbd>{data.captures.length}</kbd>}</button>)}</nav>
   <div className="sidebar-divider"/><div className="captures-head"><span>CAPTURES</span><button title="Import capture" aria-label="Import capture" disabled={busy} onClick={openCaptureImport}><Plus size={15}/></button></div>
   <div className="capture-list">{data.captures.length?data.captures.map(c=><button key={c.id} className={`capture-item ${captureId===c.id?'chosen':''}`} onClick={()=>{setCaptureId(c.id);setSelected(null);setMobileNav(false);}}><FileJson2 size={15}/><span><strong>{c.name}</strong><small>{c.frameCount} frames · {c.tools.length} tools</small>{c.provenance&&<small>{c.provenance.server} · {c.provenance.initiator}</small>}</span></button>):<div className="side-empty">No captures imported</div>}</div>
   <div className="sidebar-foot"><span className="status-dot"/> Config + capture review<br/><small>No MCP calls or outbound scan</small></div>
  </div>
  <div className="workspace" inert={mobileDrawer||undefined}><header className="topbar"><button ref={menuRef} className="mobile-menu icon-button" aria-label="Open navigation" aria-expanded={mobileDrawer} aria-controls="workspace-navigation" onClick={()=>setMobileNav(true)}><Menu size={19}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/> <strong>{tab}</strong>{capture&&tab!=='Settings'&&tab!=='Config review'&&<><ChevronRight size={14}/><span>{capture.name}</span></>}</div><div className="top-actions"><span className="privacy-pill"><span className="status-dot"/> NO OUTBOUND FETCH</span><button className="button primary" disabled={busy} onClick={openCaptureImport}><Plus size={15}/> Import capture</button></div></header>
   {notice&&<div className="notice" role="status"><Check size={15}/>{notice}<button aria-label="Dismiss notice" onClick={()=>setNotice('')}><X size={14}/></button></div>}
   {error&&!importOpen&&<div className="error-banner" role="alert"><ShieldAlert size={16}/><span>{error}</span><button aria-label="Dismiss error" onClick={()=>setError('')}><X size={14}/></button></div>}
   <main className="main-content"><div hidden={tab!=='Config review'}><ConfigReview observedTools={capture?.provenance?.initiator==='recv'?[]:capture?.tools||[]} crossCheckUnavailable={capture?.provenance?.initiator==='recv'?'This receive-initiated MCPorter scope may describe tools served by the recording client. It is excluded from configured-server name comparison. Select a send-initiated scope.':undefined} crossCheckCaveat={capture?.provenance?.initiator==='send'?'MCPorter server aliases are local to each recording and do not identify a configured server.':undefined}/></div>{tab==='Config review'?null:tab==='Settings'?<><div className="page-heading"><div><h1 tabIndex={-1}>Settings</h1><p>Storage, privacy and workspace controls.</p></div></div><div className="settings-grid"><section className="panel"><h2>Data & privacy</h2><div className="setting-row"><span>Workspace identity</span><strong>This tab only</strong></div><div className="setting-row"><span>Capture storage</span><strong>Tab memory · redacted on import</strong></div><div className="setting-row"><span>Retention</span><strong>Until you reload or close this tab</strong></div><div className="setting-row"><span>Import limit</span><strong>1 MiB / 1,000 messages</strong></div><div className="setting-row"><span>Outbound peers</span><strong>None in analysis flow</strong></div><p className="panel-note">Automatic redaction detects common tokens and secret-named fields, not every possible secret. Inspect the preview before distributing an export. Reloading or closing this tab clears the workspace. Export only after reviewing.</p><button className="button danger" onClick={deleteAll} disabled={busy||(!data.captures.length&&!data.snapshots.length)}><Trash2 size={15}/> Clear capture workspace</button></section><section className="panel"><h2>Coverage</h2><p className="panel-note">This build analyzes imported captures and configurations. It does not run servers, proxy traffic, contact a rules feed, replay calls, or prove that a server is safe.</p><div className="setting-row"><span>Security rules</span><strong>Built-in static heuristics</strong></div><div className="setting-row"><span>Model keys</span><strong>Not used</strong></div><div className="setting-row"><span>Pricing</span><strong>Free · no hosted sharing</strong></div><a className="text-link" href="https://modelcontextprotocol.io/specification/2025-06-18/server/tools" target="_blank" rel="noreferrer">MCP tool specification <ArrowRight size={14}/></a></section></div></>:!capture&&tab==='Diff'?<><div className="page-heading"><div><h1 tabIndex={-1}>Diff</h1><p>Compare independent saved or observed tool surfaces. No active capture is required.</p></div></div>{diffPane}</>:!capture?<div className="empty-state first-run"><div className="empty-icon"><Layers3 size={30}/></div><h1 tabIndex={-1}>Inspect an MCP capture</h1><p>Paste a <code>tools/list</code> response or newline-delimited JSON-RPC messages. MCPscope pairs requests and responses, validates tools, and makes the surface reviewable.</p><button className="button primary large" onClick={openCaptureImport}><Upload size={16}/> Import your first capture</button><div className="format-help"><strong>Accepted inputs</strong><span>JSON object with <code>tools</code> or <code>result.tools</code></span><span>JSONL: one JSON-RPC 2.0 message per line</span><span>Or choose MCPorter recording (JSONL) explicitly</span><span>Up to 1 MiB and 1,000 messages per import</span></div></div>:<>
    <div className="page-heading"><div><div className="heading-title"><h1 tabIndex={-1}>{tab}</h1><span className="context-badge">{capture.name}</span></div><p>{tab==='Traffic'?'Request / response pairs from the imported capture':tab==='Tools'?'Tool definitions and JSON Schema 2020-12 checks on retained masked data':tab==='Metrics'?'Observed tool-call timings and payload sizes':tab==='Diff'?'Pinned tool surfaces and structural drift':tab==='Security'?'Static indicators from tool names and descriptions':''}</p>{capture.provenance&&<p className="panel-note" aria-label="Capture provenance">{scopeDescription(capture.provenance)}</p>}</div><div className="heading-actions">{tab==='Traffic'&&<button className="button" onClick={()=>{setHandoffError('');setExportOpen(true);}}><ArrowDownToLine size={15}/> Preview export</button>}{tab==='Tools'||tab==='Diff'?<button className="button" onClick={pin} disabled={busy||!capture.surfaceObserved}><Pin size={15}/> Pin snapshot</button>:null}<button className="icon-button subtle" title="Delete capture" aria-label="Delete capture" disabled={busy} onClick={deleteCapture}><MoreHorizontal size={19}/></button></div></div>
    <div className="summary-strip"><div><span>FRAMES</span><strong>{capture.frameCount}</strong></div><div><span>TOOLS</span><strong>{capture.tools.length}</strong></div><div><span title="Catalog definition review and output review notes; some checks may be skipped">SCHEMA NOTES</span><strong className={inspection.violations.length+resultIssues.length?'amber':''}>{inspection.violations.length+resultIssues.length}</strong></div><div><span>RULE HITS</span><strong className={inspection.findings.length?'amber':''}>{inspection.findings.length}</strong></div><div className="summary-date"><span>IMPORTED</span><strong>{date(capture.createdAt)}</strong></div></div>
    {tab==='Traffic'&&<div className="content-panel">{capture.anomalies.length>0&&<div className="anomaly-strip"><ShieldAlert size={15}/><span>{capture.anomalies.length} protocol anomal{capture.anomalies.length===1?'y':'ies'}: {capture.anomalies.slice(0,3).join(' · ')}{capture.anomalies.length>3?' · …':''}</span></div>}{capture.frameCount>frames.length&&<div className="anomaly-strip"><Info size={15}/><span>Partial list: {frames.length} of {capture.frameCount} frames loaded. Export includes only loaded frames; split your workspace by deleting older captures.</span></div>}<TrafficControls key={captureId} query={filter} setQuery={setFilter} fields={facetState} setFields={setFacetState} clear={resetTraffic} choices={trafficOptions} searchRef={searchRef} visible={visible.length} total={frames.length}/>{frames.length?<><div className="table-scroll"><table className="data-table traffic-table"><thead><tr><th>#</th><th>TIME</th><th>METHOD</th><th>TOOL / TARGET</th><th>STATUS</th><th className="right">DURATION</th><th className="right">↑ BYTES</th><th className="right">↓ BYTES</th></tr></thead><tbody>{visible.map(({id,data:f})=><tr key={id} tabIndex={0} className={`${selected===id?'selected':''} ${f.status==='error'||f.status==='tool error'?'error-row':''}`} onClick={()=>{setSelected(id);setDetailTab('Summary');}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(id);setDetailTab('Summary');}}}><td className="muted mono">{String(f.ordinal+1).padStart(3,'0')}</td><td className="mono muted">{f.timestamp?new Date(f.timestamp).toLocaleTimeString():'-'}</td><td className="mono method">{f.method}</td><td className="mono">{f.toolName||'—'}</td><td><span className={`state ${f.status.replace(/\s/g,'-')}`}><span/> {f.status}</span>{outputReviewByOrdinal.has(f.ordinal)&&<span className="result-badge review-note-badge" title={outputReviewByOrdinal.get(f.ordinal)?'Catalog evidence unavailable for reliable output comparison':'Output review note; may be a mismatch or skipped comparison'}>{outputReviewByOrdinal.get(f.ordinal)?'schema unverified':'schema note'}</span>}</td><td className="right mono">{f.durationMs===null?'—':`${f.durationMs} ms`}</td><td className="right mono muted">{bytes(f.request)}</td><td className="right mono muted">{f.response?bytes(f.response):'—'}</td></tr>)}</tbody></table></div>{!visible.length&&<div className="inline-empty"><Filter size={20}/><strong>No matching frames</strong><p>Try another search, status, tool or timing filter.</p><button className="text-button" onClick={resetTraffic}>Clear filter</button></div>}</>:<div className="inline-empty"><Activity size={21}/><strong>No JSON-RPC frames in this capture</strong><p>{capture.provenance?'No request frames were retained for this scoped recording. Lifecycle or unmatched events may be noted; this is not proof of a complete record.':'This import contains a tool surface only. Open Tools to review it, or import JSONL messages to inspect traffic.'}</p><button className="text-button" onClick={()=>setTab('Tools')}>View tools <ArrowRight size={14}/></button></div>}</div>}
    {tab==='Tools'&&<SchemaEvidencePanel key={capture.id} frames={frames.map(f=>f.data)} outputNotices={resultIssues} reviews={capture.schemaEvidence} partial={frames.length<capture.frameCount}/>}
    {tab==='Tools'&&<div className="content-panel"><div className="section-bar"><strong>Tool surface</strong><span>{capture.tools.length} definitions · {inspection.violations.length} issues</span></div>{capture.surfaceCoverage!=='observed'&&<p className="heuristic-note">{capture.surfaceCoverage==='pagination-observed'?'Pagination observed;':'Surface coverage unavailable;'} a complete tool catalog is not established.</p>}{capture.tools.length?<div className="tool-list">{capture.tools.map((tool,i)=>{const violations=inspection.violations.filter(v=>v.tool===(tool.name||`Tool #${i+1}`));return <details className="tool-item" key={`${tool.name}-${i}`}><summary><span className="tool-icon"><Braces size={16}/></span><span className="tool-main"><strong className="mono">{tool.name||`Unnamed tool #${i+1}`}</strong><small>{tool.description||'No description supplied'}</small></span><span className={`state ${violations.length?'error':'ok'}`}>{violations.length?`${violations.length} issue${violations.length===1?'':'s'}`:'valid'}</span><ChevronDown size={16}/></summary><div className="tool-expanded">{violations.map((v,j)=><div className="violation" key={j}><ShieldAlert size={16}/><div><strong>{v.rule}</strong><code>{v.path}</code><p>{v.message}</p></div></div>)}<div className="schema-grid"><div><label>INPUT SCHEMA</label><pre>{pretty(tool.inputSchema??null)}</pre></div><div><label>OUTPUT SCHEMA</label><pre>{pretty(tool.outputSchema??null)}</pre></div></div></div></details>;})}</div>:<div className="inline-empty"><Braces size={20}/><strong>{capture.surfaceObserved?'Observed empty tool catalog':'No tools/list surface found'}</strong><p>{capture.surfaceObserved?'The observed tool list contains no definitions. You can pin it for comparison; absence is not proof of a complete catalog.':'Import a tools/list response to validate definitions and pin a snapshot.'}</p></div>}</div>}
    {tab==='Metrics'&&<div className="content-panel"><div className="section-bar"><strong>Per-tool performance</strong><span>From matched calls with timestamps; missing timings shown as —</span></div>{maskedCallsExcluded>0&&<p className="warning-note">{maskedCallsExcluded} recorded calls with masked tool names are excluded from per-tool metrics; the underlying frames remain in Traffic.</p>}{metrics.length?<div className="table-scroll"><table className="data-table"><thead><tr><th>TOOL</th><th className="right">REQUESTS</th><th className="right">MATCHED</th><th className="right">UNRESOLVED</th><th className="right">P50</th><th className="right">P95</th><th className="right">ERRORS</th><th className="right">AVG ↑</th><th className="right">AVG ↓</th></tr></thead><tbody>{metrics.map(m=><tr key={m.tool}><td className="mono method">{m.tool}</td><td className="right mono">{m.calls}</td><td className="right mono">{m.matched}</td><td className="right mono">{m.unresolved}</td><td className="right mono">{m.p50===null?'—':`${m.p50} ms`}</td><td className="right mono">{m.p95===null?'—':`${m.p95} ms`}</td><td className={`right mono ${m.errors?'red':''}`}>{m.errors}</td><td className="right mono muted">{m.meanIn} B</td><td className="right mono muted">{m.meanOut===null?'-':`${m.meanOut} B`}</td></tr>)}</tbody></table></div>:<div className="inline-empty"><Activity size={20}/><strong>{maskedCallsExcluded?"No attributable tool calls to measure":"No tool calls to measure"}</strong><p>{maskedCallsExcluded?"Masked names cannot identify the original tool. Review the retained frames in Traffic.":"Import JSONL containing tools/call requests and responses to calculate observed metrics."}</p></div>}</div>}
    {tab==='Metrics'&&<CaptureTimingComparison captures={data.captures} frames={data.frames}/>}
    {tab==='Diff'&&diffPane}
    {tab==='Security'&&<div className="security-layout"><div className="content-panel"><div className="section-bar"><strong>Static capability indicators</strong><span>{inspection.findings.length} rule hits</span></div><div className="warning-note"><Info size={17}/><span>Static inference, not proof. Rules inspect tool names and descriptions only; they do not execute or sandbox code, verify permissions, or certify safety.</span></div>{inspection.findings.length?<div className="findings">{inspection.findings.map((f,i)=><div className="finding" key={i}><span className={`severity ${f.severity}`}>{f.severity}</span><div><strong className="mono">{f.tool}</strong><p>{f.reason}</p></div><code>{f.rule}</code></div>)}</div>:<div className="inline-empty compact"><Check size={20}/><strong>No built-in rule hits</strong><p>This is not a clean bill of health. Review server code and credentials separately.</p></div>}</div><aside className="security-aside"><h2>Review checklist</h2><div className="checkline"><span>01</span>Inspect command and dependency provenance</div><div className="checkline"><span>02</span>Limit credentials to least privilege</div><div className="checkline"><span>03</span>Confirm side effects of each tool</div><div className="checkline"><span>04</span>Review outbound hosts and file access</div><p>Auth mode and network egress cannot be determined from a tool surface alone.</p></aside></div>}
   </>}</main>
  </div>
  {active&&tab==='Traffic'&&<ModalLayer className="drawer-backdrop" label="Frame details" onDismiss={()=>setSelected(null)}><div className="detail-drawer"><div className="drawer-head"><div><small>FRAME {String(active.data.ordinal+1).padStart(3,'0')} / {active.data.rpcId||'NOTIFICATION'}</small><h2>{active.data.method}</h2></div><button className="icon-button" aria-label="Close details" data-initial-focus onClick={()=>setSelected(null)}><X size={18}/></button></div><div className="drawer-tabs">{(['Summary','Request','Response'] as const).map(t=><button key={t} className={detailTab===t?'active':''} aria-pressed={detailTab===t} onClick={()=>setDetailTab(t)}>{t}</button>)}</div>{detailTab==='Summary'?<div className="drawer-body"><div className="detail-heading">REQUEST</div><div className="setting-row"><span>Tool</span><strong className="mono">{active.data.toolName||'—'}</strong></div><div className="setting-row"><span>JSON-RPC id</span><strong className="mono">{active.data.rpcId||'—'}</strong></div><div className="setting-row"><span>Status</span><strong>{active.data.status}</strong></div><div className="setting-row"><span>Observed duration</span><strong className="mono">{active.data.durationMs===null?'Unavailable':`${active.data.durationMs} ms`}</strong></div><div className="setting-row"><span>Request / response</span><strong className="mono">{bytes(active.data.request)} / {active.data.response?bytes(active.data.response):'—'} B</strong></div>{resultIssues.filter(issue=>issue.ordinal===active.data.ordinal).map((issue,i)=><div className="violation output-review-note" key={i}><Info size={16}/><div><strong>{isCatalogSkip(issue)?'OUTPUT REVIEW SKIPPED':'OUTPUT REVIEW NOTE'}</strong><code>{issue.path}</code><p>{issue.message}</p></div></div>)}<p className="panel-note">Timings depend on timestamps in the imported capture. No proxy-side breakdown is available.</p></div>:<div className="drawer-body"><div className="code-head"><span>{detailTab.toUpperCase()} · REDACTED</span><button className="text-button" onClick={()=>void copyText(payloadKey,payloadText)}><Copy size={13}/> Copy</button></div>{copyFeedback?.key===payloadKey&&!copyFeedback.ok?<><div role="alert" className="error-banner">Clipboard unavailable. Select and copy the redacted JSON manually.</div><textarea className="json-view config-editor" aria-label="Redacted payload for manual copying" readOnly value={payloadText} onFocus={e=>e.currentTarget.select()}/></>:<>{copyFeedback?.key===payloadKey&&copyFeedback.ok&&<div role="status" className="notice">Payload copied. Review before sharing.</div>}<pre className="json-view" tabIndex={0} aria-label="Redacted payload JSON">{payloadText}</pre></>}</div>}</div></ModalLayer>}
  {importOpen&&<ModalLayer className="modal-backdrop" label="Import capture" onDismiss={closeCaptureImport}><section className="modal import-modal"><div className="modal-head"><div><h2>Import capture</h2><p>Analyze your own JSON-RPC traffic or tool definitions.</p></div><button className="icon-button" aria-label="Close import" disabled={busy} onClick={closeCaptureImport}><X size={18}/></button></div><div className="modal-body">{error&&<div className="error-banner import-error" role="alert"><ShieldAlert size={16}/><span>{error}</span><button aria-label="Dismiss import error" onClick={()=>setError('')}><X size={14}/></button></div>}<label htmlFor="capture-format">IMPORT FORMAT</label><select id="capture-format" className="button" disabled={busy} value={importFormat} onChange={e=>{draftGeneration.current++;setImportFormat(e.target.value==='mcporter'?'mcporter':'generic');setError('');}}><option value="generic">Generic JSON / JSONL</option><option value="mcporter">MCPorter recording (JSONL)</option></select><label htmlFor="capture-name">CAPTURE NAME</label><input id="capture-name" disabled={busy} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. filesystem server · before upgrade" maxLength={80} data-initial-focus/><div className="field-head"><label htmlFor="capture-text">{importFormat==='mcporter'?'MCPORTER JSONL':'JSON OR JSONL'}</label>{importFormat==='generic'&&<><button type="button" className="text-button capture-sample" aria-describedby="capture-sample-help" disabled={busy} onClick={()=>loadCaptureSample('Fictional example',exampleCapture)}>Load fictional example</button><button type="button" className="text-button capture-sample" aria-describedby="capture-sample-help" disabled={busy} onClick={()=>loadCaptureSample(inventoryTutorialName,inventoryTutorialCapture)}>Load fictional inventory tutorial</button></>}<label className="file-label" htmlFor="capture-file"><Upload size={14}/> Choose file<input id="capture-file" type="file" accept=".json,.jsonl,.ndjson,.txt,application/json,application/x-ndjson" disabled={busy} onChange={e=>{void readCaptureFile(e.target.files?.[0]);}}/></label></div><textarea id="capture-text" disabled={busy} spellCheck={false} value={text} onChange={e=>{draftGeneration.current++;setText(e.target.value);setError('');}} placeholder={'{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":1,"result":{"tools":[...]}}'}/>{importFormat==='generic'&&<p className="input-hint" id="capture-sample-help">Fictional examples replace this draft only. The inventory tutorial contains 20 recorded messages. Select Import capture to analyze locally; existing captures are not changed.</p>}<p className="input-hint">{importFormat==='mcporter'?'Import a saved MCPorter JSONL recording. Evidence is separated by server alias and initiator; session continuity is unknown. No server is contacted.':<>One JSON-RPC object per line, or a JSON object containing <code>tools</code>.</>} 1 MiB / 1,000-message limit. Common secret patterns are masked before being retained in tab memory; inspect inputs before sharing.</p></div><div className="modal-foot"><button className="button" disabled={busy} onClick={closeCaptureImport}>Cancel</button><button className="button primary" disabled={busy||!name.trim()||!text.trim()} onClick={importCapture}>{busy?'Importing…':'Import capture'} <ArrowRight size={15}/></button></div></section></ModalLayer>}
  {exportOpen&&exportObject&&<ModalLayer className="modal-backdrop" label="Preview redacted export" onDismiss={()=>setExportOpen(false)}><section className="modal export-modal"><div className="modal-head"><div><h2>Preview redacted export</h2><p>Inspect the exact JSON that will be downloaded. Includes {exportObject.frames.length} retained frames; traffic filters do not limit export. Frame coverage does not establish raw input or tool catalog completeness.</p></div><button className="icon-button" aria-label="Close export" data-initial-focus onClick={()=>setExportOpen(false)}><X size={18}/></button></div><div className="export-warning"><ShieldAlert size={16}/> Automated masking is incomplete. Search this preview for sensitive values before sharing.</div><pre className="export-preview" tabIndex={0} aria-label="Exact redacted JSON">{pretty(exportObject)}</pre><div className="modal-foot"><button className="button" onClick={()=>setExportOpen(false)}>Cancel</button><button className="button primary" onClick={download}><ArrowDownToLine size={15}/> Download redacted JSON</button><button className="button" onClick={openHandoff}>Preview count-only HTML</button></div>{handoffError&&<p role="alert" className="export-warning">{handoffError}</p>}</section></ModalLayer>}
  {handoff&&<ModalLayer className="modal-backdrop" label="Preview count-only HTML" onDismiss={()=>setHandoff(null)}><section className="modal export-modal"><div className="modal-head"><div><h2>Count-only capture handoff</h2><p>Text preview of the exact brief. The downloaded HTML has a print-friendly layout and a fixed filename. Includes all retained frame rows for this capture, regardless of traffic filters.</p></div><button className="icon-button" aria-label="Close handoff" data-initial-focus onClick={()=>setHandoff(null)}><X size={18}/></button></div><div className="export-warning"><ShieldAlert size={16}/> No identities or payloads are included, but aggregate operational counts may still be confidential. Inspect the brief and any PDF before sharing.</div><pre className="export-preview" tabIndex={0} aria-label="Exact handoff text">{handoff.text}</pre><div className="modal-foot"><button className="button" onClick={()=>setHandoff(null)}>Cancel</button><button className="button primary" onClick={downloadHandoff}><ArrowDownToLine size={15}/> Download count-only HTML</button></div></section></ModalLayer>}
 </div>;
}
