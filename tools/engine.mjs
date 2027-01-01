import { createHash } from 'node:crypto';
import {redactText} from '../src/lib/redaction.mjs';
export const VERSION='1.0.0';
export const rules=[
 ['injection-write','Untrusted content to write-capable tool','LLM01','Tool misuse','high','Require human approval for the sink or remove its access to untrusted content.'],
 ['credential-egress','Credential reference with external sink','LLM02','Identity abuse','high','Narrow the credential scope and remove the external sink or add an approval gate.'],
 ['broad-scope','Broad declared scope','LLM06','Identity abuse','medium','Replace wildcard scope with the exact resource needed.'],
 ['unbounded-execute','Unbounded execution or deletion','LLM06','Tool misuse','high','Remove the tool or constrain it to specific paths and require approval.'],
 ['annotation-conflict','Read-only annotation conflicts with verb','LLM03','Tool misuse','high','Do not rely on the annotation; verify implementation before enabling this tool.'],
 ['unknown-tool','Unknown tool capability','LLM06','Tool misuse','low','Inspect the implementation and declare a narrow permission boundary.'],
 ['unpinned-package','Unpinned package command','LLM03','Supply chain','medium','Pin the package to a reviewed immutable version.'],
 ['remote-transport','Remote server with unverified authorization','LLM03','Supply chain','medium','Verify authentication and transport policy before rollout.']
];
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,16);
const clean=s=>redactText(s).slice(0,160);
const action=name=> /^(delete|remove|drop|destroy|transfer|execute|run_shell)/i.test(name)?'delete':/^(send|post|publish|push|upload|email)/i.test(name)?'send':/^(create|update|write|edit|set|put|add)/i.test(name)?'write':/^(read|get|list|search|fetch|browse|query|inspect)/i.test(name)?'read':'unknown';
// Validate the declaration boundary before producing a priority score or a CI gate.
// Static review accepts partial tool information; every entry point must distinguish
// absent capability data (infer unknown) from malformed supplied data (refuse).
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const nonblank=value=>typeof value==='string'&&value.trim().length>0;
// Count declared HTTP configuration, not credential presence, grants, or runtime auth.
// Nothing from header names/values, client IDs or scope strings enters evidence.
function httpAuthHints(server,counts){
 const invalid=()=>{throw Error('Malformed HTTP header or authorization declaration');};
 const plain=value=>object(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
 counts.httpServers++;
 if(Object.hasOwn(server,'headers')){
  if(!plain(server.headers))invalid();
  const entries=Object.entries(server.headers);
  if(entries.length>200)invalid();
  // RFC 9110 field names are case-insensitive tokens. Refuse literal malformed
  // names/control values and ambiguous case variants instead of counting them.
  // This does not resolve placeholders or validate actual wire authorization.
  const seen=new Set();
  for(const [name,value] of entries){
   if(!name.length||/[^!#$%&'*+.^_`|~0-9A-Za-z-]/.test(name)||typeof value!=='string'||/[\x00-\x08\x0a-\x1f\x7f]/.test(value))invalid();
   const key=name.toLowerCase();if(seen.has(key))invalid();seen.add(key);
  }
  if(entries.length){counts.headerServers++;counts.headerEntries+=entries.length;}
 }
 let oauth=false;
 if(Object.hasOwn(server,'oauth')){
  if(!plain(server.oauth)||!Object.hasOwn(server.oauth,'clientId')||!nonblank(server.oauth.clientId))invalid();
  oauth=true;
 }
 if(Object.hasOwn(server,'oauthClientId')){if(!nonblank(server.oauthClientId))invalid();oauth=true;}
 if(Object.hasOwn(server,'oauthScopes')){
  if(!Array.isArray(server.oauthScopes)||!server.oauthScopes.length||server.oauthScopes.length>200||!server.oauthScopes.every(nonblank))invalid();
  oauth=true;
 }
 if(Object.hasOwn(server,'oauthPublicClient')){if(typeof server.oauthPublicClient!=='boolean')invalid();oauth=true;}
 if(Object.hasOwn(server,'oauthGrantType')){if(!['authorization_code','client_credentials'].includes(server.oauthGrantType))invalid();oauth=true;}
 if(oauth)counts.oauthHintServers++;
 if(Object.hasOwn(server,'oidc')){if(typeof server.oidc!=='boolean')invalid();if(server.oidc)counts.oidcRequestedServers++;}
}
function configuration(input){
 if(!object(input))throw Error('Unsupported configuration: expected an MCP JSON object');
 const containers=[];
 for(const key of ['mcpServers','servers','mcp.servers']){
  if(Object.hasOwn(input,key))containers.push(input[key]);
 }
 // VS Code-style settings can also nest servers inside the MCP settings object.
 if(object(input.mcp)&&Object.hasOwn(input.mcp,'servers'))containers.push(input.mcp.servers);
 if(containers.length!==1||!object(containers[0]))throw Error('Unsupported configuration: expected exactly one server declaration object');
 const servers=containers[0], names=Object.keys(servers);
 const authHints={httpServers:0,headerServers:0,headerEntries:0,oauthHintServers:0,oidcRequestedServers:0};
 if(names.length>100)throw Error('Server limit exceeded');
 for(const name of names){
  const server=servers[name];
  if(!nonblank(name)||!object(server))throw Error('Malformed server declaration');
  if(Object.hasOwn(server,'command')&&!nonblank(server.command))throw Error('Invalid command');
  if(Object.hasOwn(server,'args')&&(!Array.isArray(server.args)||!server.args.every(arg=>typeof arg==='string')))throw Error('Invalid arguments');
  if(Object.hasOwn(server,'url')){
   if(!nonblank(server.url))throw Error('Invalid URL');
   const url=new URL(server.url);
   // HTTP(S) covers standard Streamable HTTP and legacy HTTP/SSE. WS(S) is a custom-network declaration hint, not a certified MCP transport. No endpoint is contacted.
   if(!['http:','https:','ws:','wss:'].includes(url.protocol)||!url.hostname)throw Error('Unsupported remote URL');
   if(url.protocol==='http:'||url.protocol==='https:')httpAuthHints(server,authHints);
  }
  if(Object.hasOwn(server,'env')&&!object(server.env))throw Error('Invalid environment declaration');
  if(!Object.hasOwn(server,'tools'))continue; // Unknown capabilities remain an inferred finding.
  if(!Array.isArray(server.tools)||server.tools.length>200)throw Error('Invalid tool declarations');
  // Portable client string filters are not evidence of a tool catalog or actual grants.
  if(server.tools.length&&server.tools.every(nonblank)){
   if(!Object.hasOwn(input,'mcpServers')||server.tools.some(name=>name.trim()!==name)||new Set(server.tools).size!==server.tools.length||(server.tools.includes('*')&&server.tools.length!==1))throw Error('Invalid portable tool selection');
   continue;
  }
  for(const tool of server.tools){
   if(!object(tool)||!nonblank(tool.name))throw Error('Malformed tool declaration');
   if(Object.hasOwn(tool,'scope')&&!nonblank(tool.scope))throw Error('Invalid tool scope');
   if(Object.hasOwn(tool,'annotations')){
    if(!object(tool.annotations))throw Error('Invalid annotations');
    if(Object.hasOwn(tool.annotations,'readOnlyHint')&&typeof tool.annotations.readOnlyHint!=='boolean')throw Error('Invalid read-only annotation');
   }
  }
 }
 return {servers,authHints};
}
export function scan(input){
 const {servers,authHints}=configuration(input);
 const names=Object.keys(servers).sort(); if(names.length>100) throw Error('Too many servers (limit 100)');
 const triples=[], refs=[]; let inferred=0;const toolSelection={wildcardServers:0,namedServers:0,namedEntries:0};
 for(const serverName of names){
  const s=servers[serverName]; if(!s || typeof s!=='object' || Array.isArray(s)) throw Error('Invalid server declaration');
  const name=clean(serverName); const selection=Array.isArray(s.tools)&&s.tools.length>0&&s.tools.every(nonblank);
  if(selection){if(s.tools[0]==='*')toolSelection.wildcardServers++;else{toolSelection.namedServers++;toolSelection.namedEntries+=s.tools.length;}}
  const tools=Array.isArray(s.tools)&&!selection?s.tools:[];
  if(tools.length>200) throw Error('Too many tools (limit 200 per server)');
  const add=(tool,verb,scope,origin,annotation,explicitTool=false)=>{const resource=`${name}/${clean(tool)}`; const safeScope=clean(scope); const id=hash(`${resource}|${verb}|${safeScope}`); triples.push({id,subject:'agent',action:verb,resource,scope:safeScope,origin,...(explicitTool&&tool&&clean(tool)===tool?{toolName:tool}:{}),annotation:annotation===true?'readOnlyHint:true':undefined});};
  for(const t of tools){if(typeof t?.name!=='string') continue; add(t.name,action(t.name),typeof t.scope==='string'?t.scope:'*','declared',t.annotations?.readOnlyHint,true);}
  if(!tools.length){ inferred++; add('server_capability','unknown','*','inferred'); }
  const env=s.env && typeof s.env==='object'?Object.keys(s.env):[];
  for(const key of env){refs.push({server:name,name:clean(key),kind:/TOKEN|KEY|SECRET|PASSWORD|AUTH/i.test(key)?'credential':'environment',lifetime:'unknown'});}
  if(typeof s.url==='string'){try {const u=new URL(s.url); add('remote_transport','network',u.hostname,'declared');} catch {throw Error('Invalid remote server URL');}}
  if(typeof s.command==='string' && /\b(npx|uvx|pipx)\b/.test(s.command) && !/@\d+\.\d+\.\d+/.test([s.command,...(Array.isArray(s.args)?s.args:[])].join(' '))) add('package_command','unknown','*','inferred');
 }
 if(triples.length>1000||refs.length>500) throw Error('Graph limit exceeded');
 // A full ledger is still complete until the next distinct fingerprint is omitted.
 const findings=[], fingerprints=new Set();let truncated=false;
 const emit=(ruleId,steps)=>{if(truncated)return;const r=rules.find(x=>x[0]===ruleId);const path=steps.map(t=>t.id);const fingerprint=hash(`${ruleId}|${steps.map(t=>`${t.resource}:${t.action}:${t.scope}`).join('>')}`);if(fingerprints.has(fingerprint))return;if(findings.length>=500){truncated=true;return;}fingerprints.add(fingerprint);findings.push({fingerprint,ruleId,title:r[1],severity:r[4],owasp:r[2],category:r[3],steps:path,scoreParts:{reach:steps.length,capability:r[4]==='high'?3:1,credential:ruleId==='credential-egress'?2:0},remediation:r[5],status:'open'});};
 const reads=triples.filter(t=>t.action==='read');const sinks=triples.filter(t=>['send','write','delete','network'].includes(t.action));
 injection: for(const read of reads) for(const sink of sinks){if(truncated)break injection;if(read.id!==sink.id && /email|ticket|web|fetch|search|issue|message|file/i.test(read.resource)) emit('injection-write',[read,sink]);}
 const egressSinks=sinks.filter(t=>['send','network'].includes(t.action));
 egress: for(const ref of refs.filter(r=>r.kind==='credential')) for(const sink of egressSinks){if(truncated)break egress;emit('credential-egress',[{id:hash(`credential:${ref.server}:${ref.name}`),resource:`credential:${ref.name}`,action:'read',scope:'reference'},sink]);}
 for(const t of triples){if(truncated)break;if(t.scope==='*' && t.origin==='declared') emit('broad-scope',[t]); if(t.action==='delete')emit('unbounded-execute',[t]);if(t.annotation && ['write','send','delete'].includes(t.action))emit('annotation-conflict',[t]);if(t.action==='unknown')emit(t.resource.endsWith('package_command')?'unpinned-package':'unknown-tool',[t]);if(t.action==='network')emit('remote-transport',[t]);}
 const weights={critical:25,high:15,medium:7,low:2}; const raw=findings.reduce((n,f)=>n+weights[f.severity],0);
 return {schemaVersion:1,rulesVersion:VERSION,triples,credentialRefs:refs,findings:findings.sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint)),score:Math.min(100,raw),scoreMath:`min(100, ${findings.map(f=>weights[f.severity]).join(' + ')||'0'}) = ${Math.min(100,raw)}`,coverage:{analyzed:`${names.length} server declarations, ${triples.length} triples`,notAnalyzed:'Server implementations, actual authorization, runtime tools and model behavior were not inspected. No processes started or endpoints contacted.',inferredServers:inferred,truncated,...(toolSelection.wildcardServers||toolSelection.namedServers?{toolSelection}:{}),...(authHints.httpServers?{httpAuthHints:authHints}:{})}};
}
export function compare(base,next){const before=new Map(base.findings.map(f=>[f.fingerprint,f]));const after=new Map(next.findings.map(f=>[f.fingerprint,f]));return {resolved:[...before.keys()].filter(k=>!after.has(k)),new:[...after.keys()].filter(k=>!before.has(k)),persisted:[...after.keys()].filter(k=>before.has(k)),scoreDelta:next.score-base.score};}
export function formatHttpAuthHints(hints){
 return 'HTTP declarations: '+hints.httpServers+'; servers with explicit headers: '+hints.headerServers+' ('+hints.headerEntries+' entries); OAuth-related settings: '+hints.oauthHintServers+'; OIDC requested: '+hints.oidcRequestedServers+'. Headers may be non-auth configuration. Actual authentication, credentials, permissions and client policy were not checked.';
}
export function html(report){
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Blastmap local report</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#0c1117;color:#e3eaf0;font:14px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:1000px;margin:0 auto;padding:clamp(16px,4vw,40px)}
h1{margin:0 0 12px;font-size:clamp(22px,4vw,30px)}
h2{margin:24px 0 8px;font-size:20px}
h3{margin:0 0 8px;font-size:16px}
p{margin:8px 0}
details{margin:12px 0}
summary{cursor:pointer;color:#7dd3c5;font-weight:600}
summary:focus-visible{outline:2px solid #7dd3c5;outline-offset:3px}
section{min-width:0}
article{min-width:0;border:1px solid #33404d;border-radius:5px;padding:clamp(12px,3vw,18px);margin:12px 0;background:#151e27}
pre{color:#7dd3c5;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;max-width:100%;padding:10px;background:#0c1117;border:1px solid #33404d;border-radius:4px;margin:10px 0}
code,small{color:#93a4b4}
.warning{padding:10px 12px;border-left:3px solid #efbd75;background:#33291f;color:#f0d5ad}
</style>
</head>
<body>
<main>
<header><h1>Blastmap / Local report</h1><p>Passive MCP configuration review</p></header>
<section aria-labelledby="priority-heading">
<h2 id="priority-heading">Review priority ${esc(report.score)}/100</h2>
<p>The score is a sum of heuristic rule weights capped at 100, not a probability of harm or safety certification.</p>
<p>${esc(report.coverage.analyzed)}. ${esc(report.coverage.notAnalyzed)}</p>
${report.coverage.toolSelection?`<p>Portable tool selection: ${esc(report.coverage.toolSelection.wildcardServers)} wildcard servers; ${esc(report.coverage.toolSelection.namedServers)} named-filter servers (${esc(report.coverage.toolSelection.namedEntries)} entries). Names omitted. Filters are not observed tools or verified permissions; capabilities remain unknown.</p>`:''}
${report.coverage.truncated?'<p class="warning">Coverage was truncated. The displayed findings and priority are incomplete; absence of a rule hit does not establish safety.</p>':''}
${report.coverage.httpAuthHints?`<p>${esc(formatHttpAuthHints(report.coverage.httpAuthHints))}</p>`:''}
<details><summary>Show exact score calculation</summary><p>${esc(report.scoreMath)}</p></details>
</section>
<section aria-labelledby="findings-heading">
<h2 id="findings-heading">Rule findings</h2>
<p>${esc(report.findings.length)} indicators retained.</p>
${report.findings.map(f=>`<article><h3>${esc(f.severity.toUpperCase())} · ${esc(f.title)}</h3><p>${esc(f.ruleId)} · ${esc(f.owasp)} · ${esc(f.category)}</p><pre>${f.steps.map(id=>esc(report.triples.find(t=>t.id===id)?.resource||'credential reference')).join(' → ')}</pre><p>${esc(f.remediation)}</p><small>Fingerprint: ${esc(f.fingerprint)}</small></article>`).join('')||'<p>No declared paths matched. This does not establish safety.</p>'}
</section>
</main>
</body>
</html>`;
}
