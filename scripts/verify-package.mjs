// Optional, dependency-free integrity check for a freshly extracted local package.
// The manifest is not signed. This detects incomplete or changed files relative
// to that manifest, not authenticity, trustworthiness, or concurrent mutation.
import {createReadStream} from 'node:fs';
import {lstat,readdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root=fileURLToPath(new URL('./',import.meta.url));
const manifestName='FILES.sha256.json';
const required=[
 'server.mjs','index.html','dist/main.js','review-worker.mjs',
 'src/app/globals.css','tools/blastmap.mjs','tools/capture-review.mjs','tools/surface-compare.mjs','tools/comparison-brief.mjs','tools/engine.mjs','tools/artifact.mjs','tools/client-portability.mjs','tools/codex-config-client.mjs','tools/codex-config-worker.mjs',
 'src/lib/redaction.mjs','LICENSE','THIRD-PARTY-NOTICES.json',
 'START-HERE.md','PACKAGE-PROVENANCE.json','verify-package.mjs','launch.mjs',
 'examples/config.json',
 'examples/config-reduced.json',
 'examples/capture.json',
 'examples/editor-portability.json',
 'examples/mcporter.ndjson',
 'examples/legacy-batch.jsonl',
 'examples/codex-mcp.toml',
 'examples/incident-inventory/configuration.json',
 'examples/incident-inventory/recorded-incident.ndjson',
 'examples/saved-surfaces/observed.json',
 'examples/saved-surfaces/paged-empty.json',
];
const validPath=path=>path.length<=512&&path.split('/').every(part=>
 /^[A-Za-z0-9_.-]+$/.test(part)&&part!=='.'&&part!=='..'&&!part.endsWith('.'));
const fail=message=>{throw Error(message)};
async function digest(path){
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(path))hash.update(chunk);
 return hash.digest('hex');
}
async function verify(){
 if(process.argv.length!==2)fail('Usage: node verify-package.mjs (from a fresh package folder).');
 const manifestPath=join(root,manifestName),info=await lstat(manifestPath);
 if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)fail('Invalid package manifest.');
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))fail('Invalid package manifest.');
 const entries=Object.entries(manifest);
 if(!entries.length||entries.length>10000)fail('Invalid package manifest.');
 const files=new Set([manifestName]),directories=new Set(),lower=new Set([manifestName.toLowerCase()]);
 for(const [path,hash] of entries){
  if(!validPath(path)||lower.has(path.toLowerCase())||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))fail('Invalid package manifest entry.');
  files.add(path);lower.add(path.toLowerCase());
  const parts=path.split('/');
  for(let i=1;i<parts.length;i++)directories.add(parts.slice(0,i).join('/'));
 }
 if(required.some(path=>!files.has(path)))fail('Manifest omits a required package file.');
 if([...directories].some(path=>files.has(path)))fail('Invalid package manifest path collision.');
 const seen=new Set();
 async function walk(relative=''){
  for(const entry of await readdir(join(root,relative),{withFileTypes:true})){
   const path=relative?relative+'/'+entry.name:entry.name;
   if(!files.has(path)&&!directories.has(path))fail('Unexpected files or directories; verify a fresh package folder before adding your own data.');
   // Do not follow symlinks, junctions, or unknown file types.
   const stat=await lstat(join(root,path));
   if(stat.isSymbolicLink())fail('Linked package entry is not allowed.');
   if(directories.has(path)){if(!stat.isDirectory())fail('Invalid package directory.');await walk(path);continue;}
   if(!stat.isFile())fail('Invalid package file.');
   if(path!==manifestName&&await digest(join(root,path))!==manifest[path])fail('SHA-256 mismatch: '+path);
   seen.add(path);
  }
 }
 await walk();
 if(seen.size!==files.size)fail('One or more manifest files are missing.');
 console.log('Package integrity verified: '+entries.length+' files match the included SHA-256 manifest.');
 console.log('This is not a signature or proof of authenticity. Verify the download source separately.');
}
try{await verify()}catch(error){console.error('Package integrity check failed: '+error.message);process.exitCode=1}
