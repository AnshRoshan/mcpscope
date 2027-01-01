// Native Codex configuration declaration inventory. A supported sanitized excerpt only,
// not a Codex settings resolver, effective policy validator, command runner or generic risk scan.
import {parse} from 'smol-toml';
export const CODEX_TOML_LIMIT=65536;
const MAX_DEPTH=12,MAX_NODES=5000,MAX_SERVERS=100,MAX_ENTRIES=200;
const deny=()=>{throw Error('Unsupported or over-limit Codex MCP TOML excerpt.');};
const own=(v,k)=>Object.hasOwn(v,k);
const table=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===null||Object.getPrototypeOf(v)===Object.prototype);
const text=v=>typeof v==='string';
const nonblank=v=>text(v)&&v.trim().length>0;
const bool=v=>typeof v==='boolean';
const modes=['auto','prompt','writes','approve'];
const modeCounts=()=>({auto:0,prompt:0,writes:0,approve:0,unspecified:0});
const common=new Set(['enabled','required','environment_id','enabled_tools','disabled_tools','default_tools_approval_mode','tools','startup_readiness','startup_timeout_sec','tool_timeout_sec']);
const stdio=new Set(['command','args','cwd','env','env_vars']);
const http=new Set(['url','auth','bearer_token_env_var','http_headers','env_http_headers','http_headers_helper','http_headers_helper_env_vars','oauth','oauth_resource','scopes']);
const safeKey=k=>k.length<=256&&k.trim()&&!/[\u0000-\u001f\u007f]/.test(k)&&k!=='__proto__'&&k!=='constructor'&&k!=='prototype';
function boundedGraph(root){
 const stack=[[root,0]];let count=0;
 while(stack.length){const [v,depth]=stack.pop();if(++count>MAX_NODES||depth>MAX_DEPTH)deny();
  if(Array.isArray(v)){if(v.length>MAX_ENTRIES)deny();for(const item of v)stack.push([item,depth+1]);}
  else if(table(v)){const keys=Object.keys(v);if(keys.length>MAX_ENTRIES||keys.some(k=>!safeKey(k)))deny();for(const k of keys)stack.push([v[k],depth+1]);}
  else if(!(text(v)&&v.length<=8192)&&!bool(v)&&!(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER))deny();
 }
}
function list(value,allowEmptyStrings=false){
 if(!Array.isArray(value)||value.length>MAX_ENTRIES||value.some(v=>allowEmptyStrings?!text(v):!nonblank(v)))deny();
 return value;
}
function map(value,header=false,environmentRefs=false){
 if(!table(value))deny();const seen=new Set(),entries=Object.entries(value);
 for(const [k,v] of entries){
  if(!safeKey(k)||!text(v)||(environmentRefs&&!nonblank(v)))deny();
  if(header){const folded=k.toLowerCase();
   if(!/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+$/.test(k)||seen.has(folded)||/[\u0000-\u0008\u000a-\u001f\u007f]/.test(v))deny();
   seen.add(folded);
  }
 }
 return entries;
}
function literalHttp(url){
 if(!nonblank(url)||!/^https?:\/\/[^/?#\\]/i.test(url)||/[\u0000-\u0020\u007f\\]/.test(url)||url.includes('${'))deny();
 // URL parsing is lexical only; it neither resolves hosts nor contacts endpoints.
 try{const u=new URL(url);if(!u.hostname||!['http:','https:'].includes(u.protocol))deny();}catch{deny();}
}
function checkKnown(tableValue,allowed){if(!table(tableValue)||Object.keys(tableValue).some(k=>!allowed.has(k)))deny();}
function countFlag(report,key,server,field){if(!own(server,field)){report[key].unspecified++;return;}if(!bool(server[field]))deny();report[key][server[field]?'explicitTrue':'explicitFalse']++;}
function countMode(target,entry,key){if(!own(entry,key)){target.unspecified++;return;}const mode=entry[key];if(!modes.includes(mode))deny();target[mode]++;}
function timeout(server,key,counts){if(!own(server,key))return;const n=server[key];if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER)deny();counts[key==='startup_timeout_sec'?'startupDeclaredServers':'toolDeclaredServers']++;}
export function projectCodexToml(raw){
 if(!text(raw)||Buffer.byteLength(raw,'utf8')>CODEX_TOML_LIMIT)deny();
 // Reviewed parser, bounded independently again after parsing. No unsafe key drop
 // (which would hide user-supplied declarations), no interpolation or evaluation.
 let root;try{root=parse(raw,{maxDepth:16,unsafeKeyBehaviour:'throw',integersAsBigInt:'asNeeded'});}catch{deny();}
 boundedGraph(root);
 if(!table(root)||Object.keys(root).length!==1||!own(root,'mcp_servers')||!table(root.mcp_servers))deny();
 const servers=Object.entries(root.mcp_servers);if(servers.length>MAX_SERVERS)deny();
 const report={
  schemaVersion:1,format:'codex-mcp-toml-declaration-inventory',serverCount:servers.length,
  transport:{stdio:0,http:0},enabled:{explicitTrue:0,explicitFalse:0,unspecified:0},required:{explicitTrue:0,explicitFalse:0,unspecified:0},environmentIdDeclaredServers:0,
  readiness:{connection:0,catalog:0,unspecified:0},timeouts:{startupDeclaredServers:0,toolDeclaredServers:0},
  stdioDeclarations:{argumentEntries:0,cwdDeclaredServers:0,envEntries:0,forwardedVariableServers:0,plainVariableEntries:0,explicitLocalVariableEntries:0,explicitRemoteVariableEntries:0,objectUnspecifiedSourceEntries:0},
  httpDeclarations:{staticHeaderServers:0,staticHeaderEntries:0,envHeaderServers:0,envHeaderEntries:0,overlappingHeaderNames:0,bearerReferenceServers:0,headerHelperServers:0,helperEnvListServers:0,emptyHelperEnvListServers:0,helperEnvReferenceEntries:0,oauthClientTableServers:0,oauthClientSecretDeclaredServers:0,scopeEntries:0,oauthResourceDeclaredServers:0,auth:{oauth:0,chatgpt:0,unspecified:0}},
  toolSelection:{allowListServers:0,allowListEntries:0,emptyAllowListServers:0,denyListServers:0,denyListEntries:0,emptyDenyListServers:0,bothListServers:0},
  approval:{serverDefault:modeCounts(),perTool:modeCounts(),configuredToolEntries:0,outputLimitEntries:0},
  boundary:'Explicit declarations only, including disabled servers. No effective settings, permissions, tools, authentication, credentials or risk score. No configured paths read, environment values resolved, commands run, or endpoints contacted.'
 };
 for(const [name,s] of servers){
  if(!safeKey(name)||name.length>128||!table(s)||own(s,'command')===own(s,'url'))deny();
  const local=own(s,'command'),allowed=new Set([...common,...(local?stdio:http)]);checkKnown(s,allowed);
  report.transport[local?'stdio':'http']++;
  countFlag(report,'enabled',s,'enabled');countFlag(report,'required',s,'required');
  if(own(s,'environment_id')){if(!nonblank(s.environment_id))deny();report.environmentIdDeclaredServers++;}
  if(own(s,'startup_readiness')){if(!['connection','catalog'].includes(s.startup_readiness))deny();report.readiness[s.startup_readiness]++;}else report.readiness.unspecified++;
  timeout(s,'startup_timeout_sec',report.timeouts);timeout(s,'tool_timeout_sec',report.timeouts);
  if(local){
   if(!nonblank(s.command))deny();const c=report.stdioDeclarations;
   if(own(s,'args'))c.argumentEntries+=list(s.args,true).length;
   if(own(s,'cwd')){if(!nonblank(s.cwd))deny();c.cwdDeclaredServers++;}
   if(own(s,'env'))c.envEntries+=map(s.env).length;
   if(own(s,'env_vars')){
    if(!Array.isArray(s.env_vars))deny();c.forwardedVariableServers++;
    for(const v of s.env_vars){
     if(nonblank(v)){c.plainVariableEntries++;continue;}
     checkKnown(v,new Set(['name','source']));if(!nonblank(v.name))deny();
     if(!own(v,'source'))c.objectUnspecifiedSourceEntries++;else if(v.source==='local')c.explicitLocalVariableEntries++;else if(v.source==='remote')c.explicitRemoteVariableEntries++;else deny();
    }
   }
  }else{
   literalHttp(s.url);const c=report.httpDeclarations;
   if(own(s,'auth')){if(!['oauth','chatgpt'].includes(s.auth))deny();c.auth[s.auth]++;}else c.auth.unspecified++;
   const staticHeaders=own(s,'http_headers')?map(s.http_headers,true):[],envHeaders=own(s,'env_http_headers')?map(s.env_http_headers,true,true):[];
   if(own(s,'http_headers')){c.staticHeaderServers++;c.staticHeaderEntries+=staticHeaders.length;}
   if(own(s,'env_http_headers')){c.envHeaderServers++;c.envHeaderEntries+=envHeaders.length;}
   const staticNames=new Set(staticHeaders.map(([k])=>k.toLowerCase()));c.overlappingHeaderNames+=envHeaders.filter(([k])=>staticNames.has(k.toLowerCase())).length;
   if(own(s,'bearer_token_env_var')){if(!nonblank(s.bearer_token_env_var))deny();c.bearerReferenceServers++;}
   if(own(s,'http_headers_helper')){if(!nonblank(s.http_headers_helper))deny();c.headerHelperServers++;}
   if(own(s,'http_headers_helper_env_vars')){if(!own(s,'http_headers_helper'))deny();const names=list(s.http_headers_helper_env_vars);c.helperEnvListServers++;c.helperEnvReferenceEntries+=names.length;if(!names.length)c.emptyHelperEnvListServers++;}
   if(own(s,'oauth')){
    checkKnown(s.oauth,new Set(['client_id','client_secret','callback_url']));
    if(Object.values(s.oauth).some(v=>!nonblank(v)))deny();
    c.oauthClientTableServers++;if(own(s.oauth,'client_secret'))c.oauthClientSecretDeclaredServers++;
   }
   if(own(s,'oauth_resource')){if(!nonblank(s.oauth_resource))deny();c.oauthResourceDeclaredServers++;}
   if(own(s,'scopes'))c.scopeEntries+=list(s.scopes).length;
  }
  const t=report.toolSelection;
  if(own(s,'enabled_tools')){const names=list(s.enabled_tools);t.allowListServers++;t.allowListEntries+=names.length;if(!names.length)t.emptyAllowListServers++;}
  if(own(s,'disabled_tools')){const names=list(s.disabled_tools);t.denyListServers++;t.denyListEntries+=names.length;if(!names.length)t.emptyDenyListServers++;}
  if(own(s,'enabled_tools')&&own(s,'disabled_tools'))t.bothListServers++;
  countMode(report.approval.serverDefault,s,'default_tools_approval_mode');
  if(own(s,'tools')){
   if(!table(s.tools))deny();
   for(const [toolName,entry] of Object.entries(s.tools)){
    if(!safeKey(toolName))deny();checkKnown(entry,new Set(['approval_mode','output_token_limit']));
    report.approval.configuredToolEntries++;countMode(report.approval.perTool,entry,'approval_mode');
    if(own(entry,'output_token_limit')){if(!Number.isSafeInteger(entry.output_token_limit)||entry.output_token_limit<=0)deny();report.approval.outputLimitEntries++;}
   }
  }
 }
 return report;
}
