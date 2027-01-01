import {useLayoutEffect,useRef,useState} from 'react';
import {exampleConfig} from '../lib/examples';
import type {Tool} from '../lib/analysis';
import {reviewPortability,type PortabilityReport} from '../../tools/client-portability.mjs';
type Finding={fingerprint:string;ruleId:string;title:string;severity:string;steps:string[];remediation:string};
type HttpAuthHints={httpServers:number;headerServers:number;headerEntries:number;oauthHintServers:number;oidcRequestedServers:number};
type Report={schemaVersion:number;rulesVersion:string;score:number;scoreMath:string;triples:{id:string;resource:string;action:string;origin:string;scope:string;toolName?:string}[];credentialRefs:{server:string;name:string;kind:string}[];findings:Finding[];coverage:{analyzed:string;notAnalyzed:string;inferredServers:number;truncated:boolean;toolSelection?:{wildcardServers:number;namedServers:number;namedEntries:number};httpAuthHints?:HttpAuthHints}};
type Baseline={schemaVersion:1;rulesVersion:string;score:number;fingerprints:string[];truncated:boolean};
const CONFIG_LIMIT=200000;
const BASELINE_LIMIT=1024*1024;
const countLabel=(n:number,singular:string,plural=singular+'s')=>`${n} ${n===1?singular:plural}`;
function validatedHttpAuthHints(value:unknown):HttpAuthHints|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 const keys=['httpServers','headerServers','headerEntries','oauthHintServers','oidcRequestedServers'] as const;
 if(Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)&&typeof v[k]==='number'&&Number.isSafeInteger(v[k])&&v[k]>=0))return null;
 const hints=v as HttpAuthHints;
 if(hints.headerServers>hints.httpServers||hints.oauthHintServers>hints.httpServers||hints.oidcRequestedServers>hints.httpServers)return null;
 return hints;
}
function baselineProjection(value:unknown):Baseline|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;const keys=['schemaVersion','rulesVersion','score','fingerprints','truncated'];
 if(Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.schemaVersion!==1||typeof v.rulesVersion!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(v.rulesVersion)||typeof v.score!=='number'||!Number.isInteger(v.score)||v.score<0||v.score>100||typeof v.truncated!=='boolean'||!Array.isArray(v.fingerprints)||v.fingerprints.length>500||!v.fingerprints.every(f=>typeof f==='string'&&/^[a-f0-9]{16}$/.test(f))||new Set(v.fingerprints).size!==v.fingerprints.length)return null;
 return {schemaVersion:1,rulesVersion:v.rulesVersion,score:v.score,fingerprints:[...v.fingerprints],truncated:v.truncated};
}
function projectReport(report:Report):Baseline|null{
 return baselineProjection({schemaVersion:report.schemaVersion,rulesVersion:report.rulesVersion,score:report.score,fingerprints:report.findings.map(f=>f.fingerprint),truncated:report.coverage.truncated});
}
export default function ConfigReview({observedTools,crossCheckUnavailable,crossCheckCaveat}:{observedTools:Tool[];crossCheckUnavailable?:string;crossCheckCaveat?:string}){
 const [text,setText]=useState('');const [report,setReport]=useState<Report|null>(null);const [baseline,setBaseline]=useState<Baseline|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [preview,setPreview]=useState(false);const draft=useRef(0);const scanActive=useRef(false);
 const [baselineBusy,setBaselineBusy]=useState(false);const [baselineStatus,setBaselineStatus]=useState('');const [baselineError,setBaselineError]=useState('');const baselineGeneration=useRef(0);const baselineRequest=useRef<AbortController|null>(null);
 const [status,setStatus]=useState('');const [invalidInput,setInvalidInput]=useState(false);
 const [portability,setPortability]=useState<PortabilityReport|null>(null);const [portabilityError,setPortabilityError]=useState('');
 const portabilityButton=useRef<HTMLButtonElement>(null);const portabilityHeading=useRef<HTMLHeadingElement>(null);const focusPortability=useRef(false);
 const editor=useRef<HTMLTextAreaElement>(null);const scanButton=useRef<HTMLButtonElement>(null);const resultsHeading=useRef<HTMLHeadingElement>(null);const restoreScanFocus=useRef(false);
 // Completing a scan disables its initiating button. Move focus to the result
 // or editable error only when focus has not moved elsewhere in the meantime.
 useLayoutEffect(()=>{
  if(busy||!restoreScanFocus.current)return;
  restoreScanFocus.current=false;
  if(document.querySelector('[role="dialog"],dialog[open]'))return;
  const focused=document.activeElement;
  if(focused!==document.body&&focused!==scanButton.current)return;
  const target=report?resultsHeading.current:editor.current;
  if(target?.getClientRects().length)target.focus();
 },[busy,report,error]);
 function clearPortability(){setPortability(null);setPortabilityError('');focusPortability.current=false;}
 useLayoutEffect(()=>{
  if(!focusPortability.current)return;focusPortability.current=false;
  if(document.querySelector('[role="dialog"],dialog[open]'))return;
  const active=document.activeElement;if(active===portabilityButton.current||active===document.body)portabilityHeading.current?.focus();
 },[portability,portabilityError]);
 function updateDraft(value:string){draft.current++;clearPortability();setText(value);setError('');setInvalidInput(false);setStatus('');}
 function checkPortability(){
  if(scanActive.current)return;
  focusPortability.current=document.activeElement===portabilityButton.current;setPortability(null);setPortabilityError('');
  if(text.length>CONFIG_LIMIT||new TextEncoder().encode(text).byteLength>CONFIG_LIMIT){setPortabilityError('Configuration exceeds 200 KB. Choose a smaller sanitized JSON file.');return;}
  try{setPortability(reviewPortability(JSON.parse(text)));}
  catch{setPortabilityError('Portability preflight requires valid JSON with exactly one standalone servers or mcpServers mapping and at most 100 valid server entries. This is not a static review result.');}
 }
 async function readConfig(file:File|undefined){if(!file||scanActive.current)return;const version=++draft.current;clearPortability();if(file.size>CONFIG_LIMIT){setError('Configuration exceeds 200 KB.');setInvalidInput(false);setStatus('');return;}try{const bytes=await file.arrayBuffer();if(version!==draft.current||scanActive.current)return;if(bytes.byteLength>CONFIG_LIMIT){setError('Configuration exceeds 200 KB.');setInvalidInput(false);setStatus('');return;}let raw:string;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{setError('File is not valid UTF-8. Save it as UTF-8 and try again.');setInvalidInput(false);setStatus('');return;}clearPortability();setText(raw);setError('');setInvalidInput(false);setStatus('Configuration file loaded.');}catch{if(version===draft.current){setError('Could not read this file. Try choosing it again.');setInvalidInput(false);setStatus('');}}}
 function cancelBaselineLoad(){baselineGeneration.current++;baselineRequest.current?.abort();baselineRequest.current=null;setBaselineBusy(false);}
 function clearBaseline(announce=true){cancelBaselineLoad();setBaseline(null);setBaselineError('');setBaselineStatus(announce?'Baseline cleared.':'');}
 function pinBaseline(){if(!report)return;const projected=projectReport(report);if(!projected){setBaselineError('Current review could not be saved as a baseline.');return;}cancelBaselineLoad();setBaseline(projected);setBaselineError('');setBaselineStatus('Current report pinned as baseline.');setStatus('Current report pinned as baseline.');}
 async function loadSavedBaseline(file:File|undefined){
  if(!file||scanActive.current)return;
  cancelBaselineLoad();const generation=baselineGeneration.current;const controller=new AbortController();baselineRequest.current=controller;
  const current=()=>generation===baselineGeneration.current&&!controller.signal.aborted;
  setBaselineError('');setBaselineStatus('Loading saved baseline.');setBaselineBusy(true);let failure='Saved baseline could not be loaded. Try again.';
  try{
   if(file.size>BASELINE_LIMIT){failure='Saved baseline exceeds 1 MiB.';throw Error(failure);}
   const bytes=await file.arrayBuffer();if(!current())return;
   if(bytes.byteLength>BASELINE_LIMIT){failure='Saved baseline exceeds 1 MiB.';throw Error(failure);}
   try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{failure='Saved baseline is not valid UTF-8.';throw Error(failure);}
   // Submit the selected bytes, not a reserialized or replacement-decoded string. No raw file/filename enters state.
   const response=await fetch('/api/config-baseline',{method:'POST',headers:{'content-type':'application/json'},body:bytes,signal:controller.signal});
   const value=await response.json();if(!current())return;
   if(!response.ok){failure=response.status===400?'Saved baseline is invalid or uses incompatible review versions.':response.status===429?'A local review is already running. Retry shortly.':failure;throw Error(failure);}
   const projected=baselineProjection(value);if(!projected){failure='Saved baseline response is invalid.';throw Error(failure);}
   setBaseline(projected);setBaselineStatus('Saved baseline loaded. Only the review summary is retained.');
  }catch{if(current()){setBaselineError(failure);setBaselineStatus('');}}
  finally{if(current()){baselineRequest.current=null;setBaselineBusy(false);}}
 }
 const httpAuthHints=validatedHttpAuthHints(report?.coverage.httpAuthHints);
 const before=new Set(baseline?.fingerprints);const after=new Set(report?.findings.map(f=>f.fingerprint));
 const compatible=!!(baseline&&report&&baseline.schemaVersion===report.schemaVersion&&baseline.rulesVersion===report.rulesVersion);
 const usableName=(name:string)=>!name.includes('[REDACTED]');
 const declared=new Set(report?.triples.flatMap(t=>t.origin==='declared'&&typeof t.toolName==='string'&&usableName(t.toolName)?[t.toolName]:[]));
 const allNames=observedTools.map(t=>t.name).filter((name):name is string=>typeof name==='string'&&Boolean(name));
 const omittedNames=allNames.filter(name=>!usableName(name)).length;const names=[...new Set(allNames.filter(usableName))];
 const unmatched=names.filter(n=>!declared.has(n));
 async function scan(){if(scanActive.current||baselineBusy)return;scanActive.current=true;restoreScanFocus.current=document.activeElement===scanButton.current;draft.current++;setError('');setInvalidInput(false);setStatus('Reviewing configuration…');setBusy(true);setPreview(false);setReport(null);
  try{if(text.length>CONFIG_LIMIT||new TextEncoder().encode(text).byteLength>CONFIG_LIMIT){setInvalidInput(true);throw Error('Configuration exceeds 200 KB.');}
  const res=await fetch('/api/config-review',{method:'POST',headers:{'content-type':'application/json'},body:text});
  const body=await res.json();if(!res.ok){setInvalidInput(res.status===400||res.status===413);throw Error(body.error||'Scan failed.');}setReport(body);setText('');setStatus(`Review complete: ${body.findings.length} rule indicators, ${body.triples.length} declarations.${body.coverage.truncated?' Coverage truncated.':''}`);
  }catch(e){setError(e instanceof Error?e.message:'Scan failed.');setStatus('');}finally{scanActive.current=false;setBusy(false);}
 }
 function download(){if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='mcpscope-static-review.json';a.click();URL.revokeObjectURL(url);}
 return <>
 <div className="page-heading"><div><h1>Configuration review</h1><p>Blastmap static preflight + MCPscope observed traffic. Compare declarations and captures without starting an MCP server.</p></div></div>
 <div className="config-grid"><section className="panel"><h2>Import MCP configuration</h2>
 <p className="panel-note" id="config-input-hint">Paste a JSON object containing <code>mcpServers</code> or <code>servers</code>. Portable mcpServers string tool filters are summarized without names; actual capabilities remain unknown. Commands, arguments and endpoint URLs are treated as data, never executed or contacted. Check Copilot portability uses the same draft entirely in this browser; it does not run a static review.</p>
 <label htmlFor="config-json" className="detail-heading">CONFIGURATION JSON</label><textarea id="config-json" ref={editor} aria-invalid={invalidInput||undefined} aria-describedby={error?"config-input-hint config-error":"config-input-hint"} className={`config-editor${report&&!text.trim()?' compact-editor':''}`} spellCheck={false} disabled={busy} value={text} onChange={e=>updateDraft(e.target.value)} placeholder='{"mcpServers":{"example":{"command":"node","tools":[{"name":"read_file"}]}}}'/>
 <div className="config-actions"><label className="button config-file-label"><span>Choose file</span><input type="file" accept=".json,application/json" aria-label="Choose configuration JSON" className="config-file" disabled={busy} onChange={e=>{void readConfig(e.target.files?.[0]);e.target.value='';}}/></label><button className="button" disabled={busy} onClick={()=>updateDraft(exampleConfig)}>Load fictional example</button><button className="button primary" ref={scanButton} disabled={!text.trim()||busy||baselineBusy} onClick={scan}>{busy?'Reviewing…':'Run static review'}</button><button className="button" ref={portabilityButton} disabled={!text.trim()||busy} onClick={checkPortability}>Check Copilot portability</button><button className="button" disabled={busy} onClick={()=>{updateDraft('');setReport(null);clearBaseline(false);setPreview(false);}}>Clear configuration review</button></div>
 {error&&<div id="config-error" role="alert" className="error-banner">{error}</div>}<div role="status" aria-live="polite" aria-atomic="true" className={status?"panel-note":undefined}>{status}</div></section>
 <aside className="panel"><h2>Evidence boundary</h2><p className="panel-note">No live MCP calls, remote probes, package installation, credential verification or model requests. This is a static heuristic, not exploit proof, permission enforcement or a safety certification.</p><div className="setting-row"><span>Configuration limit</span><strong>200 KB</strong></div><div className="setting-row"><span>Raw configuration</span><strong>Cleared after static review</strong></div><div className="setting-row"><span>Output</span><strong>Credential references only, patterned masking</strong></div><div className="setting-row"><span>Storage</span><strong>Tab memory</strong></div><p className="panel-note">Review every export: secret detection cannot recognize arbitrary sensitive names or freeform scopes. Portability keeps the editable draft for a follow-up static review; clear it when finished.</p></aside></div>
 {(portability||portabilityError)&&<section className="panel config-summary" aria-labelledby="portability-heading"><h2 id="portability-heading" ref={portabilityHeading} tabIndex={-1}>Copilot portability preflight</h2>
 {portabilityError?<p role="alert" className="error-banner">{portabilityError}</p>:portability&&<>
 <p className="panel-note" role="status" aria-live="polite"><strong>{portability.status==='review-needed'?'Review needed':'No listed differences'}</strong> · {countLabel(portability.serverCount,'server declaration')} · {countLabel(portability.observations.length,'hint group')}</p>
 <p className="panel-note">Input mapping: <code>{portability.inputMapping}</code>. Target: common portable Copilot JSON fields. This separate check retains only fixed guidance and aggregate counts for the supplied draft, not server names or values.</p>
 {portability.observations.length?<ul aria-label="Portability guidance">{portability.observations.map(h=><li key={h.code}><strong>{h.scope==='file'?'File-level':countLabel(h.serverCount,'server')}:</strong> {h.guidance}</li>)}</ul>:<p className="panel-note">No implemented check matched. This is not proof of client compatibility.</p>}
 <p className="warning-note">{portability.boundary} No risk score, runtime permissions or automatic migration.</p></>}
 </section>}
 <section className="panel config-summary" aria-labelledby="saved-baseline-heading"><h2 id="saved-baseline-heading">Saved comparison baseline</h2><p className="panel-note" id="saved-baseline-hint">Load a previously exported configuration review JSON (up to 1 MiB). Supplied evidence is checked for shape and compatible versions, not authenticated. Only its score, versions, rule fingerprints and truncation flag are kept in this tab.</p><div className="config-actions"><label className="button config-file-label"><span>Load saved baseline</span><input type="file" accept=".json,application/json" aria-label="Load saved baseline" aria-describedby="saved-baseline-hint" className="config-file" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void loadSavedBaseline(file);}}/></label><button className="button" disabled={!baseline&&!baselineBusy} onClick={()=>clearBaseline()}>Clear baseline</button></div>{baseline&&<><div className="setting-row"><span>Baseline rule fingerprints</span><strong>{baseline.fingerprints.length}</strong></div><div className="setting-row"><span>Baseline priority</span><strong>{baseline.score}/100</strong></div><div className="setting-row"><span>Rules version</span><strong>{baseline.rulesVersion}</strong></div>{baseline.truncated&&<p className="warning-note">Baseline coverage was truncated; comparisons are incomplete.</p>}{!report&&<p className="panel-note">Run a static review to compare with this baseline.</p>}</>}{!baseline&&!baselineBusy&&<p className="panel-note">No baseline loaded.</p>}{baselineError&&<div role="alert" className="error-banner">{baselineError}{baseline?' Previous baseline retained.':''}</div>}<div role="status" aria-live="polite" aria-atomic="true" className={baselineStatus?'panel-note':undefined}>{baselineStatus}</div></section>
 {report&&<section className="config-results" aria-labelledby="config-results-heading"><div className="page-heading"><div><h1 id="config-results-heading" ref={resultsHeading} tabIndex={-1}>Review results</h1><p>{report.coverage.analyzed}. {report.coverage.notAnalyzed}</p></div></div>
 <div className="summary-strip"><div><span>REVIEW PRIORITY</span><strong>{report.score}/100</strong></div><div><span>RULE HITS</span><strong>{report.findings.length}</strong></div><div><span>DECLARATIONS</span><strong>{report.triples.length}</strong></div><div><span>INFERRED SERVERS</span><strong>{report.coverage.inferredServers}</strong></div></div>
 {report.coverage.toolSelection&&<p className="panel-note">Portable tool selection: {report.coverage.toolSelection.wildcardServers} wildcard servers; {report.coverage.toolSelection.namedServers} named-filter servers ({report.coverage.toolSelection.namedEntries} entries). Names omitted. Filters are not observed tools or verified permissions; capabilities remain unknown.</p>}
 <p className="panel-note" aria-label="HTTP authentication declaration metadata">{httpAuthHints?<><strong>HTTP declaration metadata:</strong> {countLabel(httpAuthHints.httpServers,'HTTP(S) server')}; {countLabel(httpAuthHints.headerServers,'server')} with headers ({countLabel(httpAuthHints.headerEntries,'entry','entries')}); {countLabel(httpAuthHints.oauthHintServers,'server')} with OAuth hints; {countLabel(httpAuthHints.oidcRequestedServers,'server')} with OIDC requested. Headers may be unrelated to authentication. OAuth hints and requested OIDC are declarations only; actual authentication, credential values and grants were not verified.</>:report.coverage.httpAuthHints===undefined?<>HTTP authentication metadata was not recorded for this review. This does not establish that authentication is absent.</>:<>HTTP authentication metadata was invalid or unavailable. No counts can be established.</>}</p>
 <div className="warning-note">Score is the sum of heuristic rule weights, capped at 100, not a probability of harm. {report.coverage.truncated?'Finding coverage was truncated. ':''}{report.scoreMath}</div>
 <div className="config-actions"><button className="button" onClick={pinBaseline}>Pin as baseline</button><button className="button" aria-expanded={preview} aria-controls="config-export-preview" onClick={()=>setPreview(!preview)}>{preview?'Hide export preview':'Preview redacted report'}</button>{preview&&<button className="button primary" onClick={download}>Download reviewed JSON</button>}</div>
 {baseline&&!compatible&&<div className="panel config-summary"><h2>Configuration drift unavailable</h2><p className="warning-note">Baseline and current review use incompatible schema or rules versions. Load or pin a compatible baseline to compare.</p></div>}{baseline&&compatible&&<div className="panel config-summary"><h2>Configuration drift since baseline</h2><div className="setting-row"><span>New rule fingerprints</span><strong>{[...after].filter(x=>!before.has(x)).length}</strong></div><div className="setting-row"><span>Resolved rule fingerprints</span><strong>{[...before].filter(x=>!after.has(x)).length}</strong></div><div className="setting-row"><span>Priority change</span><strong>{report.score-baseline.score}</strong></div><p className="panel-note">Diff compares static review fingerprints only. A removed rule hit is not proof of remediation. {(baseline.truncated||report.coverage.truncated)?'Coverage was truncated; this comparison is incomplete.':''}</p></div>}
 <div className="config-grid config-summary"><div className="content-panel config-findings" role="region" aria-labelledby="config-findings-heading"><div className="section-bar"><strong id="config-findings-heading">Rule findings</strong><span>{report.findings.length} indicators</span></div>{report.findings.length?report.findings.map(f=><div className="finding" key={f.fingerprint}><span className={'severity '+f.severity}>{f.severity}</span><div><strong>{f.title}</strong><p>{f.steps.map(id=>report.triples.find(t=>t.id===id)?.resource??'Credential reference').join(' → ')}</p><p>{f.remediation}</p></div><code>{f.ruleId}</code></div>):<div className="inline-empty compact"><strong>No matched rules</strong><p>This is not evidence that the configuration is safe.</p></div>}</div><section className="panel"><h2>Cross-check imported capture</h2>{omittedNames>0&&!crossCheckUnavailable&&<p className="warning-note">Masked tool names cannot establish identity and are excluded from comparison ({omittedNames} observed definitions).</p>}{crossCheckUnavailable?<p className="warning-note">{crossCheckUnavailable}</p>:names.length?<><p className="panel-note">Compared current capture's tool names against declared tool names: exact-name comparison only, not identity or authorization verification. {crossCheckCaveat}</p><div className="setting-row"><span>Matching names</span><strong>{names.length-unmatched.length} / {names.length}</strong></div>{unmatched.length>0&&<><h2>Names without declaration match</h2><ul>{unmatched.map(n=><li key={n}>{n}</li>)}</ul></>}</>:<p className="panel-note">{omittedNames?"No unmasked names are available to compare.":"Import a tools/list capture using Import capture, then return here to compare observed names. Review results remain in tab memory until cleared or reloaded."}</p>}<h2>Credential references</h2>{report.credentialRefs.length?<ul>{report.credentialRefs.map((ref,i)=><li key={i}>{ref.server}: {ref.name} ({ref.kind})</li>)}</ul>:<p className="panel-note">No environment variable references declared. This does not establish credential absence.</p>}</section></div>
 <div id="config-export-preview" hidden={!preview}>{preview&&<div className="panel config-summary"><h2>Exact JSON export preview</h2><p className="warning-note">Inspect all fields before sharing. Automated masking is incomplete.</p><pre className="config-preview" tabIndex={0} aria-label="Exact redacted JSON">{JSON.stringify(report,null,2)}</pre></div>}</div>
 </section>}</>;
}
