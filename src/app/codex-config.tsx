import {useEffect,useLayoutEffect,useRef,useState} from 'react';

// This view accepts only a count-only projection, never parser output or source strings.
const LIMIT=65536;
const FORMAT='codex-mcp-toml-declaration-inventory';
const BOUNDARY='Explicit declarations only, including disabled servers. No effective settings, permissions, tools, authentication, credentials or risk score. No configured paths read, environment values resolved, commands run, or endpoints contacted.';
const EXAMPLE='[mcp_servers.demo_local]\ncommand = "fictional-command"\nenabled = false\nenabled_tools = []\n\n[mcp_servers.demo_http]\nurl = "https://fixture.invalid/mcp"\nbearer_token_env_var = "FICTIONAL_TOKEN"\n';
type CountTree={ [key:string]:string|CountTree };
type Counts={ [key:string]:number|Counts };
const shape:CountTree={
 serverCount:'Server declarations',
 transport:{stdio:'Stdio servers',http:'HTTP(S) servers'},
 enabled:{explicitTrue:'Explicitly enabled',explicitFalse:'Explicitly disabled',unspecified:'Enabled unspecified'},
 required:{explicitTrue:'Explicitly required',explicitFalse:'Explicitly not required',unspecified:'Required unspecified'},
 environmentIdDeclaredServers:'Environment ID declared',
 readiness:{connection:'Connection readiness',catalog:'Catalog readiness',unspecified:'Readiness unspecified'},
 timeouts:{startupDeclaredServers:'Startup timeout declared',toolDeclaredServers:'Tool timeout declared'},
 stdioDeclarations:{
  argumentEntries:'Argument entries',cwdDeclaredServers:'Working directory declared',envEntries:'Environment entries',forwardedVariableServers:'Forwarded-variable list declared',plainVariableEntries:'Plain variable references',explicitLocalVariableEntries:'Explicit local variable references',explicitRemoteVariableEntries:'Explicit remote variable references',objectUnspecifiedSourceEntries:'Object references with source unspecified'
 },
 httpDeclarations:{
  staticHeaderServers:'Static headers declared',staticHeaderEntries:'Static header entries',envHeaderServers:'Environment headers declared',envHeaderEntries:'Environment header entries',overlappingHeaderNames:'Overlapping static/environment header names',bearerReferenceServers:'Bearer token reference declared',headerHelperServers:'Header helper declared',helperEnvListServers:'Helper environment list declared',emptyHelperEnvListServers:'Empty helper environment lists',helperEnvReferenceEntries:'Helper environment reference entries',oauthClientTableServers:'OAuth client table declared',oauthClientSecretDeclaredServers:'OAuth client secret field declared',scopeEntries:'Scope entries',oauthResourceDeclaredServers:'OAuth resource declared',auth:{oauth:'Explicit OAuth mode',chatgpt:'Explicit ChatGPT mode',unspecified:'Auth unspecified'}
 },
 toolSelection:{allowListServers:'Allow-list declared',allowListEntries:'Allow-list entries',emptyAllowListServers:'Empty allow-lists',denyListServers:'Deny-list declared',denyListEntries:'Deny-list entries',emptyDenyListServers:'Empty deny-lists',bothListServers:'Both lists declared'},
 approval:{serverDefault:{auto:'Default: auto',prompt:'Default: prompt',writes:'Default: writes',approve:'Default: approve',unspecified:'Default: unspecified'},perTool:{auto:'Per-tool: auto',prompt:'Per-tool: prompt',writes:'Per-tool: writes',approve:'Per-tool: approve',unspecified:'Per-tool: unspecified'},configuredToolEntries:'Configured per-tool entries',outputLimitEntries:'Output-limit entries'}
};
const groups:{title:string;keys:string[]}[]=[
 {title:'Server declarations',keys:['transport','enabled','required','environmentIdDeclaredServers','readiness','timeouts']},
 {title:'Stdio fields',keys:['stdioDeclarations']},{title:'HTTP fields',keys:['httpDeclarations']},
 {title:'Tool selection',keys:['toolSelection']},{title:'Approval settings',keys:['approval']}
];
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function project(value:unknown,expected:CountTree):Counts|null{
 if(!record(value)||Object.keys(value).length!==Object.keys(expected).length)return null;
 const counts:Counts={};
 for(const [key,node] of Object.entries(expected)){
  if(!Object.hasOwn(value,key))return null;const v=value[key];
  if(typeof node==='string'){
   if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>5000)return null;counts[key]=v;
  }else{const sub=project(v,node);if(!sub)return null;counts[key]=sub;}
 }
 return counts;
}
type Report={schemaVersion:1;format:typeof FORMAT;boundary:typeof BOUNDARY;counts:Counts};
const at=(counts:Counts,key:string)=>typeof counts[key]==='number'?counts[key] as number:0;
function validate(value:unknown):Report|null{
 if(!record(value)||value.schemaVersion!==1||value.format!==FORMAT||value.boundary!==BOUNDARY)return null;
 const {schemaVersion:_v,format:_f,boundary:_b,...data}=value;
 const counts=project(data,shape);if(!counts)return null;
 const total=at(counts,'serverCount');
 if(total>100)return null;
 for(const key of ['transport','enabled','required','readiness']){
  const group=counts[key] as Counts;if(Object.values(group).reduce<number>((sum,v)=>sum+Number(v),0)!==total)return null;
 }
 return {schemaVersion:1,format:FORMAT,boundary:BOUNDARY,counts};
}
function rows(counts:Counts,labels:CountTree,keys=Object.keys(labels)):{label:string;value:number}[]{
 return keys.flatMap(key=>{
  const label=labels[key],value=counts[key];
  return typeof label==='string'?[{label,value:value as number}]:rows(value as Counts,label);
 });
}
export default function CodexConfig(){
 const [text,setText]=useState(''),[report,setReport]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
 const draft=useRef(0),request=useRef<AbortController|null>(null),editor=useRef<HTMLTextAreaElement>(null),runButton=useRef<HTMLButtonElement>(null),resultHeading=useRef<HTMLHeadingElement>(null),advanceFocus=useRef(false);
 useEffect(()=>()=>{draft.current++;request.current?.abort();request.current=null;},[]);
 useLayoutEffect(()=>{
  if(busy||!advanceFocus.current)return;advanceFocus.current=false;
  if(document.querySelector('[role="dialog"],dialog[open]'))return;
  if(document.activeElement!==document.body&&document.activeElement!==runButton.current)return;
  const target=report?resultHeading.current:editor.current;if(target?.getClientRects().length)target.focus();
 },[busy,report,error]);
 function update(value:string){draft.current++;setLoading(false);setText(value);setReport(null);setError('');setStatus('');}
 function clear(){
  draft.current++;request.current?.abort();request.current=null;advanceFocus.current=false;
  setBusy(false);setLoading(false);setText('');setReport(null);setError('');setStatus('TOML inventory cleared.');
 }
 async function readFile(file:File|undefined){
  if(!file||request.current)return;const generation=++draft.current;setText('');setReport(null);setError('');setStatus('Reading selected file.');setLoading(true);
  let failure='Could not read this file. Choose a sanitized TOML file and retry.';
  try{
   if(file.size>LIMIT){failure='TOML exceeds 64 KiB (65,536 bytes).';throw Error(failure);}
   const bytes=await file.arrayBuffer();if(generation!==draft.current)return;
   if(bytes.byteLength>LIMIT){failure='TOML exceeds 64 KiB (65,536 bytes).';throw Error(failure);}
   let raw:string;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{failure='File is not valid UTF-8.';throw Error(failure);}
   if(generation!==draft.current)return;
   setText(raw);setStatus('TOML excerpt loaded. Review the draft, then run the inventory.');
  }catch{if(generation===draft.current){setError(failure);setStatus('');}}
  finally{if(generation===draft.current)setLoading(false);}
 }
 async function run(){
  if(request.current||loading||!text.trim())return;
  const controller=new AbortController();request.current=controller;const generation=++draft.current;
  const current=()=>generation===draft.current&&!controller.signal.aborted;
  advanceFocus.current=document.activeElement===runButton.current;setReport(null);setError('');setBusy(true);setStatus('Reviewing selected TOML on this local workbench.');
  let failure='The local inventory could not be completed. Retry with a smaller sanitized excerpt.';
  try{
   if(text.length>LIMIT||new TextEncoder().encode(text).byteLength>LIMIT){failure='TOML exceeds 64 KiB (65,536 bytes).';throw Error(failure);}
   const res=await fetch('/api/codex-config',{method:'POST',headers:{'content-type':'application/toml'},body:text,signal:controller.signal,cache:'no-store'});
   if(!current())return;
   if(!res.ok){
    failure=res.status===400?'Unsupported or invalid MCP-only Codex TOML excerpt.':res.status===413?'TOML exceeds 64 KiB (65,536 bytes).':res.status===429?'Another local review is running. Retry shortly.':res.status===504?'TOML processing deadline exceeded. Split the excerpt and retry.':failure;
    throw Error(failure);
   }
   const value=await res.json();if(!current())return;
   const projected=validate(value);if(!projected){failure='The local inventory response is not the supported count-only format.';throw Error(failure);}
   setReport(projected);setText('');setStatus('Count-only inventory complete. The raw excerpt has been cleared.');
  }catch{if(current()){setError(failure);setStatus('');}}
  finally{if(current()){request.current=null;setBusy(false);}}
 }
 function download(){
  if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify({schemaVersion:1,format:FORMAT,...report.counts,boundary:BOUNDARY},null,2)+'\n'],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='mcpscope-codex-declarations.json';link.click();URL.revokeObjectURL(url);
 }
 const total=report?at(report.counts,'serverCount'):0,transport=report?report.counts.transport as Counts:null;
 return <details className="panel config-summary codex-inventory" aria-label="Codex TOML declaration inventory">
  <summary>Codex TOML declaration inventory <span className="codex-inventory-tag">Count-only</span></summary>
  <p className="panel-note" id="codex-input-hint">Explicitly choose a separately sanitized native Codex excerpt containing only <code>mcp_servers</code> tables (64 KiB maximum). Do not load your personal configuration file or real credentials. The selected text is sent only to this loopback workbench's isolated parser, never to configured endpoints. This is separate from JSON review and Copilot portability.</p>
  <label htmlFor="codex-toml" className="detail-heading">SANITIZED MCP-ONLY TOML</label>
  <textarea id="codex-toml" className={`config-editor${report&&!text?' compact-editor':''}`} ref={editor} spellCheck={false} autoComplete="off" aria-describedby="codex-input-hint" value={text} disabled={busy} onChange={e=>update(e.target.value)} placeholder={'[mcp_servers.fictional]\ncommand = "fictional-command"'}/>
  <div className="config-actions">
   <label className="button config-file-label"><span>Choose TOML excerpt</span><input className="config-file" type="file" accept=".toml,application/toml" aria-label="Choose TOML excerpt" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void readFile(file);}}/></label>
   <button className="button" disabled={busy} onClick={()=>update(EXAMPLE)}>Load fictional TOML example</button>
   <button className="button primary" ref={runButton} disabled={busy||loading||!text.trim()} onClick={()=>void run()}>{busy?'Counting declarations.':'Run Codex inventory'}</button>
   <button className="button" disabled={!text&&!report&&!busy&&!loading&&!error} onClick={clear}>Clear TOML inventory</button>
  </div>
  {error&&<p role="alert" className="error-banner">{error}</p>}
  <p role="status" aria-live="polite" className="panel-note">{status}</p>
  {report&&transport&&<section aria-labelledby="codex-inventory-result">
   <h2 id="codex-inventory-result" ref={resultHeading} tabIndex={-1}>Declaration inventory</h2>
   <dl className="codex-count-summary">
    <div><dt>Server declarations</dt><dd>{total}</dd></div><div><dt>Stdio</dt><dd>{at(transport,'stdio')}</dd></div><div><dt>HTTP(S)</dt><dd>{at(transport,'http')}</dd></div>
   </dl>
   <p className="warning-note">{BOUNDARY} This is not a risk or compatibility verdict.</p>
   <details className="codex-inventory-counts"><summary>All declaration counts</summary>
    <div className="codex-count-grid">{groups.map(group=><section key={group.title}><h3>{group.title}</h3><dl>{rows(report.counts,shape,group.keys).map(row=><div className="setting-row" key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl></section>)}</div>
   </details>
   <div className="config-actions"><button className="button" onClick={download}>Download count-only TOML inventory</button></div>
   <p className="panel-note">Counts can still reveal aggregate confidential information. Inspect before sharing; this export is not a static review artifact or a saved comparison baseline.</p>
  </section>}
 </details>;
}
