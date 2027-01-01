// Offline field-level preflight for a *chosen target*, not a schema validator or converter.
// No filesystem/network/environment lookups. Output vocabulary is fixed and never echoes input.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.hasOwn(value,key);
const nonblank = value => typeof value === 'string' && value.trim().length > 0;
const common = new Set(['type','command','args','env','cwd','url','headers','tools','oauthClientId']);
const reviewed = new Set([...common,'envFile','oauth','auth','dev','sandbox','sandboxEnabled']);
// Documented editor-context names overlap syntactically with portable braced environment names.
// We cannot establish how a target interprets a token from the JSON alone.
const editorTokens = new Set(['userHome','workspaceFolder','workspaceFolderBasename','file','fileWorkspaceFolder','relativeFile','relativeFileDirname','fileBasename','fileBasenameNoExtension','fileExtname','fileDirname','fileDirnameBasename','cwd','lineNumber','columnNumber','selectedText','execPath','defaultBuildTask','pathSeparator','/']);
const qualifiedEditor = new Set(['workspaceFolder','workspaceFolderBasename','command','config']);
const hints = {
  rootMapping:'Use an mcpServers mapping in portable Copilot JSON; renaming the wrapper alone does not convert its contents.',
  rootInputs:'An editor inputs field is present; portable Copilot JSON does not provide those prompts. Arrange target-side input handling separately.',
  rootSandbox:'Editor sandbox rules do not configure the destination harness. Review destination policy independently.',
  extraRoot:'Other root fields are outside this preflight. Do not copy a whole client settings file.',
  serverFields:'Unrecognized server fields were present. Compare their meaning with destination documentation.',
  missingTransport:'No explicit transport discriminator. Check the target accepts the declaration; no transport was inferred.',
  otherTransport:'Transport discriminator is outside the documented stdio/http/sse subset.',
  transportShape:'The transport and command/URL field shapes do not match the common target forms.',
  localSocket:'An editor socket or named-pipe URL is present. Do not assume the destination supports it.',
  endpointShape:'A literal remote URL is outside the common absolute HTTP(S) form. Review its transport; no connection was tested.',
  environmentFile:'Portable Copilot JSON does not load an editor envFile. Do not copy its contents into shared configuration.',
  inputExpression:'An editor input expression is present. The target will not prompt for it.',
  editorEnvironment:'Editor environment-reference syntax differs from the portable braced form; never substitute secrets into the file.',
  workspaceExpression:'A token matches documented editor-context syntax. It may have another meaning as a portable environment name; verify its intended target-side interpretation.',
  bareBinding:'A bare-dollar token was found. It may be literal or interpreted by another client; check the intended notation.',
  bindingLocation:'A substitution appears outside the documented common portable environment-reference fields. Check target-specific support; nothing was expanded.',
  development:'Editor dev/watch configuration does not transfer to portable JSON.',
  serverSandbox:'Editor sandbox configuration is not a portable enforcement policy.',
  oauthShape:'Nested authentication options or an unexpected flat OAuth client ID declaration need review. Verify target authentication separately.',
  environmentValue:'Portable stdio environment values use strings. Review other value shapes.',
  serverArguments:'Arguments must be an array of strings in the common stdio form.',
  headerShape:'The headers declaration is not an unambiguous literal HTTP field map. Review names, string values, controls and case-insensitive duplicates; nothing was sent.',
  toolsShape:'Portable tools are a string selection, not catalog objects or verified permissions. Review empty, malformed or ambiguous selectors.',
  workingDirectory:'Explicit working directories depend on the target host and config surface. Verify the path there.',
  unexaminedBindings:'Some interpolation syntax was not recognized in reviewed fields. Consult the target client; nothing was expanded.'
};
const order=Object.keys(hints);
// Shared fixed vocabulary for count-only before/after evidence; never derived from input.
const fileHints=new Set(['rootMapping','rootInputs','rootSandbox','extraRoot']);
export const PORTABILITY_HINTS=Object.freeze(order.map(code=>Object.freeze({code,scope:fileHints.has(code)?'file':'server',guidance:hints[code]})));

function validLiteralEndpoint(value){
 // Parsing is lexical only; URL construction does not contact a network or expand variables.
 if(!/^https?:\/\/[^/?#\\]/i.test(value)||value!==value.trim()||/[\u0000-\u0020\u007f\\]/.test(value))return false;
 try{const parsed=new URL(value);return Boolean(parsed.hostname)&&['http:','https:'].includes(parsed.protocol);}catch{return false;}
}
function validHeaderMap(value){
 if(!object(value))return false;const seen=new Set();
 for(const [key,v] of Object.entries(value)){
  const lower=key.toLowerCase();if(!/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+$/.test(key)||seen.has(lower)||typeof v!=='string'||/[\u0000-\u0008\u000a-\u001f\u007f]/.test(v))return false;seen.add(lower);
 }
 return true;
}
function validSelection(value){return Array.isArray(value)&&value.length>0&&value.every(v=>nonblank(v)&&v===v.trim())&&new Set(value).size===value.length&&(!value.includes('*')||value.length===1);}
export function reviewPortability(input){
 if(!object(input)||own(input,'mcp.servers')||(object(input.mcp)&&own(input.mcp,'servers')))throw Error('Expected one standalone servers or mcpServers mapping');
 const roots=['servers','mcpServers'].filter(key=>own(input,key));
 if(roots.length!==1||!object(input[roots[0]]))throw Error('Expected one standalone servers or mcpServers mapping');
 const root=roots[0],entries=Object.entries(input[root]);
 if(entries.length>100||entries.some(([name,s])=>!nonblank(name)||!object(s)))throw Error('Invalid or oversized server map');
 const global=new Set(),counts=new Map();
 if(root==='servers')global.add('rootMapping');
 if(own(input,'inputs'))global.add('rootInputs');
 if(own(input,'sandbox'))global.add('rootSandbox');
 if(Object.keys(input).some(k=>![root,'inputs','sandbox'].includes(k)))global.add('extraRoot');
 function inspectText(s,hit){
  if(typeof s!=='string')return;
  // A bare token can also be intended literal text, especially in scripts; only flag uncertainty.
  if(/\$[A-Za-z_][A-Za-z0-9_]*/.test(s))hit.add('bareBinding');
  if(!s.includes('${'))return;
  // Flat tokens only. Do not parse shell/default expressions or infer host values.
  // indexOf scans disjoint source spans (linear, including unterminated input).
  let pos=0;while((pos=s.indexOf('${',pos))!==-1){
   const end=s.indexOf('}',pos+2);if(end<0){hit.add('unexaminedBindings');break;}
   const token=s.slice(pos+2,end);pos=end+1;
   const colon=token.indexOf(':'),prefix=colon<0?token:token.slice(0,colon),suffix=colon<0?'':token.slice(colon+1);
   if(token.includes('${'))hit.add('unexaminedBindings');
   else if(/^[A-Za-z_][A-Za-z0-9_]*:-[^{}]*$/.test(token)){/* documented portable default, even if the variable is named input or env */}
   else if(prefix==='input'&&colon>=0)hit.add(nonblank(suffix)?'inputExpression':'unexaminedBindings');
   else if(prefix==='env'&&colon>=0)hit.add(nonblank(suffix)?'editorEnvironment':'unexaminedBindings');
   else if(editorTokens.has(token)||(colon>=0&&qualifiedEditor.has(prefix)&&!suffix.startsWith('-')&&nonblank(suffix)))hit.add('workspaceExpression');
   else if(!/^[A-Za-z_][A-Za-z0-9_]*(?::-[^{}]*)?$/.test(token))hit.add('unexaminedBindings');
  }
 }
 for(const [,s] of entries){
  const hit=new Set(),type=s.type;
  if(Object.keys(s).some(k=>!reviewed.has(k)))hit.add('serverFields');
  if(!own(s,'type'))hit.add('missingTransport');else if(!['stdio','http','sse'].includes(type))hit.add('otherTransport');
  if((type==='stdio'&&(!nonblank(s.command)||own(s,'url')||own(s,'headers')))||(['http','sse'].includes(type)&&(!nonblank(s.url)||own(s,'command')||own(s,'args')||own(s,'env')||own(s,'cwd')))||(own(s,'command')&&own(s,'url')))hit.add('transportShape');
  if(typeof s.url==='string'){
   if(/^(unix|pipe):\/\//i.test(s.url))hit.add('localSocket');
   else if(['http','sse'].includes(type)&&nonblank(s.url)&&!s.url.includes('${')&&!validLiteralEndpoint(s.url))hit.add('endpointShape');
  }
  if(own(s,'envFile'))hit.add('environmentFile');if(own(s,'dev'))hit.add('development');
  if(own(s,'sandbox')||own(s,'sandboxEnabled'))hit.add('serverSandbox');
  if(own(s,'oauth')||own(s,'auth')||(own(s,'oauthClientId')&&(!['http','sse'].includes(type)||!nonblank(s.oauthClientId))))hit.add('oauthShape');if(own(s,'cwd'))hit.add('workingDirectory');
  if(own(s,'env')&&(!object(s.env)||Object.values(s.env).some(v=>typeof v!=='string')))hit.add('environmentValue');
  if(own(s,'args')&&(!Array.isArray(s.args)||s.args.some(v=>typeof v!=='string')))hit.add('serverArguments');
  if(own(s,'headers')&&!validHeaderMap(s.headers))hit.add('headerShape');
  if(own(s,'tools')&&!validSelection(s.tools))hit.add('toolsShape');
  for(const v of [s.url,s.cwd,s.oauthClientId])if(typeof v==='string'&&v.includes('${'))hit.add('bindingLocation');
  for(const v of [s.command,s.url,s.cwd,s.oauthClientId])inspectText(v,hit);
  if(Array.isArray(s.args))for(const v of s.args)inspectText(v,hit);
  for(const map of [s.env,s.headers])if(object(map))for(const v of Object.values(map))inspectText(v,hit);
  for(const code of hit)counts.set(code,(counts.get(code)??0)+1);
 }
 const observations=order.filter(code=>global.has(code)||counts.has(code)).map(code=>({code,scope:global.has(code)?'file':'server',...(global.has(code)?{}:{serverCount:counts.get(code)}),guidance:hints[code]}));
 return {version:1,target:'copilot-portable-json-common-fields',inputMapping:root,serverCount:entries.length,status:observations.length?'review-needed':'no-listed-differences',observations,
  boundary:'Count-only static hints, not a compatibility verdict. The client was not identified or run; no values were resolved and no files were converted.'};
}
