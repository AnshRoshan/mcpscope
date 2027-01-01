import { createHash } from 'node:crypto';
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
const clean=s=>String(s).replace(/(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{10,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_.-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|(?:postgres(?:ql)?|mongodb|https?):\/\/[^\s@]+@[^\s]+)/g,'[REDACTED]').slice(0,160);
const action=name=> /^(delete|remove|drop|destroy|transfer|execute|run_shell)/i.test(name)?'delete':/^(send|post|publish|push|upload|email)/i.test(name)?'send':/^(create|update|write|edit|set|put|add)/i.test(name)?'write':/^(read|get|list|search|fetch|browse|query|inspect)/i.test(name)?'read':'unknown';
export function scan(input){
 if(!input || typeof input!=='object' || Array.isArray(input)) throw Error('Unsupported configuration: expected an MCP JSON object');
 const servers=input.mcpServers ?? input.servers ?? input['mcp.servers'];
 if(!servers || typeof servers!=='object' || Array.isArray(servers)) throw Error('Unsupported configuration: expected mcpServers or servers object');
 const names=Object.keys(servers).sort(); if(names.length>100) throw Error('Too many servers (limit 100)');
 const triples=[], refs=[]; let inferred=0;
 for(const serverName of names){
  const s=servers[serverName]; if(!s || typeof s!=='object' || Array.isArray(s)) throw Error('Invalid server declaration');
  const name=clean(serverName); const tools=Array.isArray(s.tools)?s.tools:[];
  if(tools.length>200) throw Error('Too many tools (limit 200 per server)');
  const add=(tool,verb,scope,origin,annotation)=>{const resource=`${name}/${clean(tool)}`; const id=hash(`${resource}|${verb}|${scope}`); triples.push({id,subject:'agent',action:verb,resource,scope:clean(scope),origin,annotation:annotation===true?'readOnlyHint:true':undefined});};
  for(const t of tools){if(typeof t?.name!=='string') continue; add(t.name,action(t.name),typeof t.scope==='string'?t.scope:'*','declared',t.annotations?.readOnlyHint);}
  if(!tools.length){ inferred++; add('server_capability','unknown','*','inferred'); }
  const env=s.env && typeof s.env==='object'?Object.keys(s.env):[];
  for(const key of env){refs.push({server:name,name:clean(key),kind:/TOKEN|KEY|SECRET|PASSWORD|AUTH/i.test(key)?'credential':'environment',lifetime:'unknown'});}
  if(typeof s.url==='string'){try {const u=new URL(s.url); add('remote_transport','network',u.hostname,'declared');} catch {throw Error('Invalid remote server URL');}}
  if(typeof s.command==='string' && /\b(npx|uvx|pipx)\b/.test(s.command) && !/@\d+\.\d+\.\d+/.test([s.command,...(Array.isArray(s.args)?s.args:[])].join(' '))) add('package_command','unknown','*','inferred');
 }
 if(triples.length>1000||refs.length>500) throw Error('Graph limit exceeded');
 const findings=[];
 const emit=(ruleId,steps)=>{if(findings.length>=500)return;const r=rules.find(x=>x[0]===ruleId);const path=steps.map(t=>t.id);const fingerprint=hash(`${ruleId}|${steps.map(t=>`${t.resource}:${t.action}:${t.scope}`).join('>')}`);if(findings.some(f=>f.fingerprint===fingerprint))return;findings.push({fingerprint,ruleId,title:r[1],severity:r[4],owasp:r[2],category:r[3],steps:path,scoreParts:{reach:steps.length,capability:r[4]==='high'?3:1,credential:ruleId==='credential-egress'?2:0},remediation:r[5],status:'open'});};
 const reads=triples.filter(t=>t.action==='read');const sinks=triples.filter(t=>['send','write','delete','network'].includes(t.action));
 for(const read of reads) for(const sink of sinks){if(findings.length>=500)break;if(read.id!==sink.id && /email|ticket|web|fetch|search|issue|message|file/i.test(read.resource)) emit('injection-write',[read,sink]);}
 for(const ref of refs.filter(r=>r.kind==='credential')) for(const sink of sinks.filter(t=>['send','network'].includes(t.action))) emit('credential-egress',[{id:hash(`credential:${ref.server}:${ref.name}`),resource:`credential:${ref.name}`,action:'read',scope:'reference'},sink]);
 for(const t of triples){if(t.scope==='*' && t.origin==='declared') emit('broad-scope',[t]); if(t.action==='delete')emit('unbounded-execute',[t]);if(t.annotation && ['write','send','delete'].includes(t.action))emit('annotation-conflict',[t]);if(t.action==='unknown')emit(t.resource.endsWith('package_command')?'unpinned-package':'unknown-tool',[t]);if(t.action==='network')emit('remote-transport',[t]);}
 const weights={critical:25,high:15,medium:7,low:2}; const raw=findings.reduce((n,f)=>n+weights[f.severity],0);
 return {schemaVersion:1,rulesVersion:VERSION,triples,credentialRefs:refs,findings:findings.sort((a,b)=>a.fingerprint.localeCompare(b.fingerprint)),score:Math.min(100,raw),scoreMath:`min(100, ${findings.map(f=>weights[f.severity]).join(' + ')||'0'}) = ${Math.min(100,raw)}`,coverage:{analyzed:`${names.length} server declarations, ${triples.length} triples`,notAnalyzed:'Server implementations, actual authorization, runtime tools and model behavior were not inspected. No processes started or endpoints contacted.',inferredServers:inferred,truncated:findings.length>=500}};
}
export function compare(base,next){const before=new Map(base.findings.map(f=>[f.fingerprint,f]));const after=new Map(next.findings.map(f=>[f.fingerprint,f]));return {resolved:[...before.keys()].filter(k=>!after.has(k)),new:[...after.keys()].filter(k=>!before.has(k)),persisted:[...after.keys()].filter(k=>before.has(k)),scoreDelta:next.score-base.score};}
export function html(report){const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Blastmap local report</title><style>body{font:14px system-ui;background:#0c1117;color:#e3eaf0;max-width:1000px;margin:40px auto;padding:16px}article{border:1px solid #33404d;padding:16px;margin:12px 0}code,pre{color:#7dd3c5}small{color:#93a4b4}</style><h1>Blastmap / Local report</h1><h2>Review priority ${esc(report.score)}/100</h2><p>${esc(report.scoreMath)}</p><p>${esc(report.coverage.analyzed)}. ${esc(report.coverage.notAnalyzed)}</p>${report.findings.map(f=>`<article><strong>${esc(f.severity.toUpperCase())} · ${esc(f.title)}</strong><p>${esc(f.ruleId)} · ${esc(f.owasp)} · ${esc(f.category)}</p><pre>${f.steps.map(id=>esc(report.triples.find(t=>t.id===id)?.resource||'credential reference')).join(' → ')}</pre><p>${esc(f.remediation)}</p><small>${esc(f.fingerprint)}</small></article>`).join('')||'<p>No declared paths matched. This does not establish safety.</p>'}</html>`;}
