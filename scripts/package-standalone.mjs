import {mkdir,readFile,writeFile,copyFile,readdir,stat,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join,resolve,dirname} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const args=process.argv.slice(2),options=new Map();
for(let i=0;i<args.length;i+=2){
 const key=args[i],value=args[i+1];
 if(!['--out','--ci-source-sha'].includes(key)||!value||value.startsWith('--')||options.has(key))throw Error('Usage: node scripts/package-standalone.mjs [--out NEW_DIRECTORY] [--ci-source-sha EXACT_CI_COMMIT]');
 options.set(key,value);
}
const validVersion=v=>typeof v==='string'&&v.length<=64&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(v);
if(!validVersion(manifest.version))throw Error('Invalid package version');
const ciSha=options.get('--ci-source-sha');
// The final hosted package step, after its source gate, supplies this explicit
// SHA. Ordinary packages (including those built during the gate) claim nothing
// about their source, even in an environment with GitHub-related variables.
let provenance={schema:'mcpscope.package-provenance/1',packageVersion:manifest.version,
 buildKind:'local',sourceCommit:null,sourceGate:'not-asserted'};
if(ciSha!==undefined){
 if(!/^[a-f0-9]{40}$/.test(ciSha)||process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_SHA!==ciSha)throw Error('CI provenance requires the explicit matching GitHub Actions commit.');
 // Confirm the exact clean checkout. Do not inherit Git overrides, print
 // paths/branch names or read arbitrary CI metadata. This is not attestation.
 const env={PATH:process.env.PATH??'',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
  ...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
 const git=parts=>spawnSync('git',['--no-optional-locks','-c','core.fsmonitor=false','-c','core.untrackedCache=false',...parts],
  {cwd:root,env,stdio:['ignore','pipe','ignore'],encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:16384});
 const head=git(['rev-parse','--verify','HEAD']),status=git(['status','--porcelain=v1','--untracked-files=normal']);
 if(head.error||head.status!==0||head.stdout.trim()!==ciSha||status.error||status.status!==0||status.stdout!=='')throw Error('CI provenance requires the exact clean source checkout.');
 provenance={...provenance,buildKind:'hosted-preview',sourceCommit:ciSha,sourceGate:'reported-passed'};
}
const out=resolve(options.get('--out')||join(root,'dist',`mcpscope-local-${manifest.version}`));
// Refuse overwriting any existing folder, even if a previous package was interrupted.
await mkdir(out,{recursive:false});
const files=new Map([
 ['scripts/verify-package.mjs','verify-package.mjs'],['scripts/launch-portable.mjs','launch.mjs'],['server.mjs','server.mjs'],['index.html','index.html'],['dist/main.js','dist/main.js'],['dist/review-worker.mjs','review-worker.mjs'],['src/app/globals.css','src/app/globals.css'],['tools/blastmap.mjs','tools/blastmap.mjs'],['tools/capture-review.mjs','tools/capture-review.mjs'],['tools/surface-compare.mjs','tools/surface-compare.mjs'],['tools/comparison-brief.mjs','tools/comparison-brief.mjs'],['tools/engine.mjs','tools/engine.mjs'],['tools/artifact.mjs','tools/artifact.mjs'],['tools/client-portability.mjs','tools/client-portability.mjs'],['tools/codex-config-client.mjs','tools/codex-config-client.mjs'],['dist/codex-config-worker.mjs','tools/codex-config-worker.mjs'],['src/lib/redaction.mjs','src/lib/redaction.mjs'],['LICENSE','LICENSE']
]);
const hashes={};
async function record(path){const data=await readFile(join(out,path));hashes[path]=createHash('sha256').update(data).digest('hex');}
async function copy(source,target){await mkdir(dirname(join(out,target)),{recursive:true});await copyFile(source,join(out,target));await record(target);}
for(const [source,target] of files){if(!(await stat(join(root,source))).isFile())throw Error(`Missing built file: ${source}`);await copy(join(root,source),target);}
// Ship only reviewed fictional fixtures, never an examples directory tree or
// arbitrary local data. Reject linked entries and cap the entire fixture set.
const exampleFiles=[
 'config.json',
 'config-reduced.json',
 'capture.json',
 'editor-portability.json',
 'mcporter.ndjson',
 'legacy-batch.jsonl',
 'codex-mcp.toml',
 'incident-inventory/configuration.json',
 'incident-inventory/recorded-incident.ndjson',
 'saved-surfaces/observed.json',
 'saved-surfaces/paged-empty.json',
];
let exampleBytes=0;
for(const relative of exampleFiles){
 const source='docs/examples/'+relative,target='examples/'+relative;
 const parts=source.split('/');let current=root;
 for(let i=0;i<parts.length;i++){
  current=join(current,parts[i]);const info=await lstat(current);
  if(info.isSymbolicLink()||(i===parts.length-1?(!info.isFile()||info.size>8192):!info.isDirectory()))throw Error('Invalid bundled fictional example: '+relative);
 }
 const data=await readFile(current);exampleBytes+=data.length;
 if(data.length===0||data.length>8192||exampleBytes>24*1024)throw Error('Bundled fictional examples exceed limits');
 await mkdir(dirname(join(out,target)),{recursive:true});await writeFile(join(out,target),data,{flag:'wx'});await record(target);
}
const runtimeNames=new Set(),queue=Object.keys(manifest.dependencies);
const notices=[];
while(queue.length){const name=queue.shift();if(runtimeNames.has(name))continue;runtimeNames.add(name);
 const dir=join(root,'node_modules',name);const meta=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));
 if(meta.name!==name||typeof meta.version!=='string')throw Error('Unexpected package metadata');
 const licenseFiles=(await readdir(dir,{withFileTypes:true})).filter(x=>x.isFile()&&/^(licen[sc]e|notice|copying)(?:\.|$)/i.test(x.name));
 if(!licenseFiles.length)throw Error(`Missing third-party license: ${name}`);
 const safeName=name.replace(/[^a-z0-9_.-]/gi,'_');const paths=[];
 for(const entry of licenseFiles){const target=`third-party/${safeName}/${entry.name}`;await copy(join(dir,entry.name),target);paths.push(target);}
 notices.push({name,version:meta.version,license:meta.license||'See included license files',files:paths});
 queue.push(...Object.keys(meta.dependencies||{}),...Object.keys(meta.peerDependencies||{}).filter(x=>Object.hasOwn(manifest.dependencies,x)));
}
await writeFile(join(out,'THIRD-PARTY-NOTICES.json'),JSON.stringify(notices.sort((a,b)=>a.name.localeCompare(b.name)),null,2)+'\n');await record('THIRD-PARTY-NOTICES.json');
await writeFile(join(out,'PACKAGE-PROVENANCE.json'),JSON.stringify(provenance,null,2)+'\n');await record('PACKAGE-PROVENANCE.json');
const sourceNotice=provenance.buildKind==='hosted-preview'
 ?'Hosted preview metadata reports source commit '+provenance.sourceCommit+' and that its source verification gate completed.'
 :'Local package: source commit unknown and source verification not asserted.';

await writeFile(join(out,'START-HERE.md'),`# MCPscope local workbench ${manifest.version}

Requires Node.js 24 or newer; no Bun, package installation, DB or API credentials required in this prebuilt folder.

Optional first check, before adding any inputs or reports: run node verify-package.mjs to verify this fresh folder matches the included SHA-256 manifest. This checks integrity, not authenticity.

${sourceNotice} See PACKAGE-PROVENANCE.json (also listed in FILES.sha256.json). The metadata is a build-time report, not a signature, attestation or proof of independent verification. Compare any claimed source commit with the trusted release notes; the package verifier only checks bytes against the included manifest.

## Try the local workbench

1. Open a terminal here and optionally run \`node launch.mjs --check\` to check Node, required files, the reported package provenance and loopback port availability. This is readiness, not integrity.
2. Run \`node launch.mjs\` (direct \`node server.mjs\` still works). If the port is occupied, try \`node launch.mjs --port 4318\` with another unused port.
3. Open the printed loopback URL yourself (default http://127.0.0.1:4317).
4. In Configuration review choose examples/config.json and Run static review. Then Import capture, choose examples/capture.json (generic format), and inspect Traffic, Tools, Metrics and Config review. Expect one high finding, three request frames (two matched, one pending), and a paginated tool catalog, not a complete inventory. Optionally expand Codex TOML declaration inventory in Config review and choose examples/codex-mcp.toml for a separate count-only inventory of a fictional MCP-only excerpt (not a JSON review).
5. For the longer inventory incident select examples/incident-inventory/configuration.json and examples/incident-inventory/recorded-incident.ndjson. Import as generic capture. Use the traffic and schema filters to find mismatches, notification boundaries and unresolved calls; the captured synthetic access-token marker illustrates masking, not a real secret.
6. For scoped recordings select examples/mcporter.ndjson and explicit MCPorter format. For historical generic JSON-RPC batch evidence choose examples/legacy-batch.jsonl in generic mode. Neither imports live data or proves a negotiated protocol revision.
7. Stop the foreground server with Ctrl+C. The app stores reviews only in tab memory; export reviewed reports before closing.

## Offline examples (no server required)

These commands work from this extracted folder without source files, network access, Bun or dependencies. All eleven example files are deliberately fictional, include no real accounts, endpoints or recordings, and fall under the included MIT license. Synthetic command names, reserved .invalid URLs and fake credential/path markers are test data: never run or resolve them.

\`\`\`sh
node tools/blastmap.mjs scan examples/config.json --summary-json
node tools/blastmap.mjs portability examples/editor-portability.json
node tools/capture-review.mjs examples/capture.json
node tools/blastmap.mjs scan examples/incident-inventory/configuration.json --summary-json
node tools/capture-review.mjs examples/incident-inventory/recorded-incident.ndjson
node tools/capture-review.mjs examples/mcporter.ndjson --format mcporter
node tools/capture-review.mjs examples/legacy-batch.jsonl
node tools/capture-review.mjs examples/legacy-batch.jsonl --summary-version 2
node tools/blastmap.mjs codex-config examples/codex-mcp.toml
node tools/surface-compare.mjs examples/saved-surfaces/observed.json examples/saved-surfaces/paged-empty.json
\`\`\`

Read the helpdesk review's heuristic score (15/100; one high finding), portability's advisory counts (not effective policy), generic capture's three retained frames and pending call, inventory's two static findings and eleven retained frames (including one notification), and the MCPorter summary's three independent scopes. Historical batch evidence retains four matched frames; it does not establish current batch support or intra-batch execution order. The explicit summary version 2 adds two retained tool-call input verdicts (one valid, one invalid), not output-pass or authorization evidence. The default summary version 1 is unchanged. The Codex inventory shows three server declarations, not a converted configuration, risk score or authorization check. The saved surfaces are independent examples; the second has an observed empty page, so one name not observed after is unconfirmed, not a proven removal.

## Create a fictional static comparison brief

Use distinct fresh output names. The reduced fictional config removes the declared write tool. These commands create before/after review artifacts and a printable, count-only HTML comparison. A finding no longer matching does not prove remediation. Open the HTML yourself if desired. Outputs in this folder mean the fresh-package integrity check will report extra files; keep the original ZIP or use a separate fresh extraction for future checks.

\`\`\`sh
node tools/blastmap.mjs scan examples/config.json --artifact example-before.json
node tools/blastmap.mjs scan examples/config-reduced.json --artifact example-after.json
node tools/blastmap.mjs diff-report example-before.json example-after.json example-comparison.html
\`\`\`

The commands refuse to overwrite existing files; use new names for a repeat run. For piped or redirected UTF-8 input, explicitly use \`node tools/capture-review.mjs -\`; standard input must reach EOF within five seconds and fit the same 1 MiB cap. File input remains the alternative. Replace the example paths with your own explicitly selected sanitized local files when ready; check the individual CLI's help for options and limits.

Only use on a trusted single-user machine. Never expose it to the public network or paste actual secrets. Configuration and capture analysis is passive and heuristic, and masking is incomplete. No real server execution, authorization verification, live proxying or certification.

LICENSE and THIRD-PARTY-NOTICES.json identify bundled dependency notices. FILES.sha256.json lists included file hashes, not a signature.
`);await record('START-HERE.md');
await writeFile(join(out,'FILES.sha256.json'),JSON.stringify(hashes,null,2)+'\n');
console.log(`Standalone local folder created: ${out} (${Object.keys(hashes).length} hashed files; ${notices.length} dependency notices).`);
