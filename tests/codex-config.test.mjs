import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,realpath,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {projectCodexToml} from '../tools/codex-config-projection.mjs';
import {reviewCodexToml,CODEX_TOML_LIMIT} from '../tools/codex-config-client.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const cli=join(root,'tools','blastmap.mjs'),fixture=join(root,'docs','examples','codex-mcp.toml');
const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',timeout:15000});
const marker='FICTIONAL_PRIVATE';
async function scratch(fn){
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-codex-toml-'));
 try{return await fn(tmp);}
 finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-codex-toml-'));await rm(target,{recursive:true,force:true});}
}
test('actual CLI/worker parses documented native TOML subset, preserving declaration distinctions without names or values',async()=>{
 const raw=await readFile(fixture,'utf8'),actual=projectCodexToml(raw),result=run('codex-config',fixture);
 assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');assert.deepEqual(JSON.parse(result.stdout),actual);
 assert.deepEqual(await reviewCodexToml(raw),actual);
 assert.equal(actual.serverCount,3);assert.deepEqual(actual.transport,{stdio:2,http:1});
 assert.deepEqual(actual.enabled,{explicitTrue:1,explicitFalse:1,unspecified:1});assert.deepEqual(actual.required,actual.enabled);
 assert.deepEqual(actual.readiness,{connection:1,catalog:1,unspecified:1});assert.equal(actual.environmentIdDeclaredServers,1);
 assert.deepEqual(actual.timeouts,{startupDeclaredServers:1,toolDeclaredServers:1});
 assert.deepEqual(actual.stdioDeclarations,{argumentEntries:2,cwdDeclaredServers:1,envEntries:1,forwardedVariableServers:1,plainVariableEntries:1,explicitLocalVariableEntries:1,explicitRemoteVariableEntries:1,objectUnspecifiedSourceEntries:1});
 assert.deepEqual(actual.httpDeclarations,{staticHeaderServers:1,staticHeaderEntries:1,envHeaderServers:1,envHeaderEntries:1,overlappingHeaderNames:1,bearerReferenceServers:1,headerHelperServers:1,helperEnvListServers:1,emptyHelperEnvListServers:0,helperEnvReferenceEntries:1,oauthClientTableServers:1,oauthClientSecretDeclaredServers:1,scopeEntries:1,oauthResourceDeclaredServers:1,auth:{oauth:1,chatgpt:0,unspecified:0}});
 assert.deepEqual(actual.toolSelection,{allowListServers:2,allowListEntries:2,emptyAllowListServers:1,denyListServers:2,denyListEntries:1,emptyDenyListServers:1,bothListServers:2});
 assert.deepEqual(actual.approval,{serverDefault:{auto:1,prompt:1,writes:0,approve:0,unspecified:1},perTool:{auto:0,prompt:0,writes:1,approve:0,unspecified:1},configuredToolEntries:2,outputLimitEntries:2});
 for(const value of [marker,'fictional.local','remote_demo','fictional-runtime','fictional-helper','fictional.read','example.invalid','resource.invalid','X-Fictional'])assert.ok(!result.stdout.includes(value),value);
 assert.ok(!Object.hasOwn(actual,'score')&&!Object.hasOwn(actual,'findings'));assert.match(actual.boundary,/No effective settings/);
 assert.equal(run('codex-config','--help').status,0);
 assert.equal(run('scan',fixture).status,1);assert.equal(run('portability',fixture).status,1);
});
test('literal shapes only: malformed, mixed, unsafe, unsupported policy and duplicate TOML keys refuse without source echo',async()=>scratch(async tmp=>{
 const server='[mcp_servers.fixture]\n';
 const bad=[
  '{"mcp_servers":{}}','model = "FICTIONAL_PRIVATE_MODEL"\n'+server+'command="x"',
  '[[mcp_servers.foo]]\ncommand="x"',server+'command="x"\ncommand="y"',
  server+'command="x"\nurl="https://fixture.invalid"',server+'enabled=false',
  server+'command=2',server+'command="x"\nheaders={A="value"}',
  server+'url="https://fixture.invalid"\nenv={X="value"}',server+'url="file:///FICTIONAL_PRIVATE_PATH"',
  server+'url="https:///fixture.invalid"',server+'url="${FICTIONAL_PRIVATE_ENDPOINT}"',
  server+'command="x"\nenv_vars=[{name="X",source="other"}]',
  server+'command="x"\nenv_vars=[{name="X",source="local",extra=true}]',
  server+'command="x"\nargs=[2]',server+'command="x"\nenv={X=2}',
  server+'command="x"\nenabled="false"',server+'command="x"\nstartup_timeout_sec=nan',
  server+'command="x"\ntool_timeout_sec=9223372036854775807',
  server+'command="x"\nunknown_policy=true',server+'url="https://fixture.invalid"\nauth="unsupported"',
  server+'url="https://fixture.invalid"\nbearer_token="FICTIONAL_PRIVATE_SECRET"',
  server+'url="https://fixture.invalid"\nhttp_headers_helper_env_vars=["X"]',
  server+'url="https://fixture.invalid"\nhttp_headers={Authorization="x",authorization="y"}',
  server+'url="https://fixture.invalid"\nhttp_headers={"Bad Header"="x"}',
  server+'url="https://fixture.invalid"\nhttp_headers={A="x\\nY"}',
  server+'url="https://fixture.invalid"\nenv_http_headers={A=""}',
  server+'command="x"\nenabled_tools=[true]',server+'command="x"\ndefault_tools_approval_mode="unknown"',
  server+'command="x"\n[mcp_servers.fixture.tools.read]\noutput_token_limit=0',
  '[mcp_servers."__proto__"]\ncommand="x"','[mcp_servers.constructor]\ncommand="x"',
  server+'command="x"\n[mcp_servers.fixture.env]\nprototype="x"',
  '[mcp_servers.fixture]\ncommand="FICTIONAL_PRIVATE_UNTERMINATED'
 ];
 for(const [i,raw] of bad.entries())assert.throws(()=>projectCodexToml(raw),/Unsupported or over-limit/,String(i));
 const file=join(tmp,marker+'.toml');
 for(const value of [bad[0],bad[1],bad[24],bad.at(-1),Buffer.from([0xff]),Buffer.alloc(CODEX_TOML_LIMIT+1,65)]){
  await writeFile(file,value);const r=run('codex-config',file);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.match(r.stderr,/SCAN_ERROR/);assert.ok(!r.stderr.includes(marker));
 }
 assert.equal(run('scan',file).status,1,'JSON scan mode remains unchanged and does not auto-detect TOML');
 await assert.rejects(reviewCodexToml(bad.at(-1)),/preflight failed/);
}));
test('size, deep inline/dotted tables, server, list and total graph counts are bounded',async()=>{
 const empty='[mcp_servers]\n';assert.equal(projectCodexToml(empty).serverCount,0);
 const exact=empty+'#'+'x'.repeat(CODEX_TOML_LIMIT-Buffer.byteLength(empty)-1);
 assert.equal(Buffer.byteLength(exact),CODEX_TOML_LIMIT);assert.equal((await reviewCodexToml(exact)).serverCount,0);
 assert.throws(()=>projectCodexToml(exact+'x'),/over-limit/);
 assert.equal(projectCodexToml('# x\n'.repeat(8000)+empty).serverCount,0);
 const servers=n=>Array.from({length:n},(_,i)=>'[mcp_servers.s'+i+']\ncommand="x"\n').join('');
 assert.equal(projectCodexToml(servers(100)).serverCount,100);assert.throws(()=>projectCodexToml(servers(101)),/over-limit/);
 const nested='[mcp_servers.'+'x.'.repeat(24)+'y]\ncommand="x"';
 assert.throws(()=>projectCodexToml(nested),/over-limit/);
 assert.throws(()=>projectCodexToml('[mcp_servers.fixture]\ncommand="x"\nargs='+ '['.repeat(20)+'"x"'+']'.repeat(20)),/over-limit/);
 const args=n=>'['+Array(n).fill('""').join(',')+']';
 assert.equal(projectCodexToml('[mcp_servers.fixture]\ncommand="x"\nargs='+args(200)).stdioDeclarations.argumentEntries,200);
 assert.throws(()=>projectCodexToml('[mcp_servers.fixture]\ncommand="x"\nargs='+args(201)),/over-limit/);
 const many=Array.from({length:50},(_,i)=>'[mcp_servers.s'+i+']\ncommand="x"\nargs='+args(100)+'\n').join('');
 assert.ok(Buffer.byteLength(many)<CODEX_TOML_LIMIT);assert.throws(()=>projectCodexToml(many),/over-limit/);
});
test('CLI worker deadline terminates an owned inert synthetic worker that never returns', {timeout:20000},async()=>scratch(async tmp=>{
 // Copy only the launcher into a disposable folder and substitute a harmless
 // nonresponding test worker. No actual configured command is executed.
 await copyFile(join(root,'tools','codex-config-client.mjs'),join(tmp,'codex-config-client.mjs'));
 await writeFile(join(tmp,'codex-config-worker.mjs'),'setInterval(()=>{},1000);\n');
 const {reviewCodexToml:bounded}=await import(pathToFileURL(join(tmp,'codex-config-client.mjs')).href);
 const started=Date.now();await assert.rejects(bounded('[mcp_servers]'),/preflight failed/);const elapsed=Date.now()-started;
 assert.ok(elapsed>=4500&&elapsed<15000,'worker was terminated near the configured deadline');
}));

test('actual worker treats commands, paths, env forwarding and HTTP helper declarations only as data', {timeout:15000},async()=>{
 let connections=0,requests=0;
 const server=createServer((_req,res)=>{requests++;res.writeHead(503);res.end();});server.on('connection',()=>connections++);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 try{
  const text=[
   '[mcp_servers.fictionalLocal]','command="fictional-nonexistent-executable"','cwd="fictional-private-nonexistent-directory"','env_vars=["FICTIONAL_PRIVATE_ENV_DO_NOT_RESOLVE"]',
   '[mcp_servers.fictionalHttp]','url="http://127.0.0.1:'+server.address().port+'/fictional"','auth="chatgpt"','http_headers_helper="fictional-nonexistent-helper"','bearer_token_env_var="FICTIONAL_PRIVATE_TOKEN"',
   '[mcp_servers.fictionalOther]','url="https://example.invalid/fictional"'
  ].join('\n');
  const r=await reviewCodexToml(text);
  assert.deepEqual(r.transport,{stdio:1,http:2});assert.deepEqual(r.httpDeclarations.auth,{oauth:0,chatgpt:1,unspecified:1});
  assert.equal(r.stdioDeclarations.cwdDeclaredServers,1);assert.equal(r.stdioDeclarations.plainVariableEntries,1);
  assert.equal(r.httpDeclarations.headerHelperServers,1);assert.equal(r.httpDeclarations.bearerReferenceServers,1);
  const explicitEmpty=await reviewCodexToml(text.replace('bearer_token_env_var=','http_headers_helper_env_vars=[]\n'+'bearer_token_env_var='));assert.equal(r.httpDeclarations.helperEnvListServers,0);assert.equal(explicitEmpty.httpDeclarations.helperEnvListServers,1);assert.equal(explicitEmpty.httpDeclarations.emptyHelperEnvListServers,1);assert.equal(explicitEmpty.httpDeclarations.helperEnvReferenceEntries,0);
  assert.equal(connections,0);assert.equal(requests,0);assert.doesNotMatch(JSON.stringify(r),/FICTIONAL_PRIVATE|fictional-nonexistent|127\.0\.0\.1|example\.invalid/);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
