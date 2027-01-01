import {mkdir,readFile,writeFile,copyFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join,resolve,dirname} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const args=process.argv.slice(2);
if(args.length>2||(args.length&&args[0]!=='--out')||(args.length===1))throw Error('Usage: node scripts/package-standalone.mjs [--out NEW_DIRECTORY]');
const out=resolve(args[1]||join(root,'dist',`mcpscope-local-${manifest.version}`));
// Refuse overwriting any existing folder, even if a previous package was interrupted.
await mkdir(out,{recursive:false});
const files=new Map([
 ['scripts/verify-package.mjs','verify-package.mjs'],['scripts/launch-portable.mjs','launch.mjs'],['server.mjs','server.mjs'],['index.html','index.html'],['dist/main.js','dist/main.js'],['dist/review-worker.mjs','review-worker.mjs'],['src/app/globals.css','src/app/globals.css'],['tools/blastmap.mjs','tools/blastmap.mjs'],['tools/capture-review.mjs','tools/capture-review.mjs'],['tools/surface-compare.mjs','tools/surface-compare.mjs'],['tools/comparison-brief.mjs','tools/comparison-brief.mjs'],['tools/engine.mjs','tools/engine.mjs'],['tools/artifact.mjs','tools/artifact.mjs'],['tools/client-portability.mjs','tools/client-portability.mjs'],['tools/codex-config-client.mjs','tools/codex-config-client.mjs'],['dist/codex-config-worker.mjs','tools/codex-config-worker.mjs'],['src/lib/redaction.mjs','src/lib/redaction.mjs'],['LICENSE','LICENSE']
]);
const hashes={};
async function record(path){const data=await readFile(join(out,path));hashes[path]=createHash('sha256').update(data).digest('hex');}
async function copy(source,target){await mkdir(dirname(join(out,target)),{recursive:true});await copyFile(source,join(out,target));await record(target);}
for(const [source,target] of files){if(!(await stat(join(root,source))).isFile())throw Error(`Missing built file: ${source}`);await copy(join(root,source),target);}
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
await writeFile(join(out,'START-HERE.md'),`# MCPscope local workbench ${manifest.version}\n\nRequires Node.js 24 or newer; no Bun, package installation, DB or API credentials required in this prebuilt folder.\n\nOptional first check, before adding any inputs or reports: run node verify-package.mjs to verify this fresh folder matches the included SHA-256 manifest. This checks integrity, not authenticity.\n\n1. Open a terminal here and optionally run \`node launch.mjs --check\` to check Node, required files and loopback port availability. This is readiness, not integrity.\n2. Run \`node launch.mjs\` (direct \`node server.mjs\` still works). If the port is occupied, try \`node launch.mjs --port 4318\` with another unused port.\n3. Open the printed loopback URL yourself (default http://127.0.0.1:4317).\n4. Load the fictional configuration example, run static review, then import the fictional capture to try the cross-check, tools, metrics and redacted export.\n5. Stop the foreground server with Ctrl+C. The app stores reviews only in tab memory; export reviewed reports before closing.\n\nOptional offline CLI: \`node tools/blastmap.mjs scan your-config.json --artifact report.json\`. Use scan --summary-json for count-only configuration automation, or node tools/blastmap.mjs portability your-config.json for advisory client portability preflight. For count-only offline traffic summaries, use node tools/capture-review.mjs your-capture.json (add --format mcporter for explicit recorder NDJSON). Compare two explicit saved capture artifacts with node tools/surface-compare.mjs before.json after.json. For a count-only printable before/after configuration brief, use node tools/blastmap.mjs diff-report before.json after.json review-comparison.html with two valid static review artifacts and a new output path. For a count-only native Codex MCP TOML declaration inventory, use node tools/blastmap.mjs codex-config sanitized-mcp-excerpt.toml with an explicit sanitized MCP-only excerpt. None of these commands starts a server. The input is treated as data, not executed.\n\nOnly use on a trusted single-user machine. Never expose it to the public network or paste actual secrets. Configuration and capture analysis is passive and heuristic, and masking is incomplete. No real server execution, authorization verification, live proxying or certification.\n\nLICENSE and THIRD-PARTY-NOTICES.json identify bundled dependency notices. FILES.sha256.json lists included file hashes, not a signature.\n`);await record('START-HERE.md');
await writeFile(join(out,'FILES.sha256.json'),JSON.stringify(hashes,null,2)+'\n');
console.log(`Standalone local folder created: ${out} (${Object.keys(hashes).length} hashed files; ${notices.length} dependency notices).`);
