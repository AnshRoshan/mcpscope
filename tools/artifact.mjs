import {createHash} from 'node:crypto';
import {VERSION} from './engine.mjs';

// Validates structural evidence, not authenticity, redaction, or factual accuracy.
// Keep file/request byte limits and UTF-8 decoding at the input boundary.
export function validateArtifact(value){
 const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const bounded=(v,max,min=1)=>typeof v==='string'&&v.length>=min&&v.length<=max;
 const integer=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
 const fingerprint=v=>typeof v==='string'&&/^[a-f0-9]{16}$/.test(v);
 const array=(v,max)=>Array.isArray(v)&&v.length<=max;
 const invalid=()=>{throw Error('Invalid artifact');};
 if(!record(value)||value.schemaVersion!==1||!bounded(value.rulesVersion,64)||!integer(value.score,100)||!bounded(value.scoreMath,4096)||!array(value.findings,500)||!array(value.triples,1000)||!array(value.credentialRefs,500)||!record(value.coverage))invalid();
 const coverage=value.coverage;
 if(!bounded(coverage.analyzed,2048)||!bounded(coverage.notAnalyzed,2048)||!integer(coverage.inferredServers,100)||typeof coverage.truncated!=='boolean'||(coverage.truncated&&value.findings.length!==500))invalid();
 if(coverage.toolSelection!==undefined){
  const s=coverage.toolSelection;
  if(!record(s)||Object.keys(s).length!==3||!integer(s.wildcardServers,100)||!integer(s.namedServers,100)||!integer(s.namedEntries,20000)||s.wildcardServers+s.namedServers<1||s.wildcardServers+s.namedServers>coverage.inferredServers||s.namedEntries<s.namedServers||s.namedEntries>s.namedServers*200)invalid();
 }
 if(coverage.httpAuthHints!==undefined){
  const h=coverage.httpAuthHints;
  if(!record(h)||Object.keys(h).length!==5||!integer(h.httpServers,100)||h.httpServers<1||!integer(h.headerServers,h.httpServers)||!integer(h.headerEntries,20000)||h.headerEntries<h.headerServers||h.headerEntries>h.headerServers*200||!integer(h.oauthHintServers,h.httpServers)||!integer(h.oidcRequestedServers,h.httpServers))invalid();
 }
 const ids=new Set();
 for(const t of value.triples){
  if(!record(t)||!fingerprint(t.id)||t.subject!=='agent'||!['read','write','send','delete','network','unknown'].includes(t.action)||!bounded(t.resource,512)||!bounded(t.scope,512,0)||!['declared','inferred'].includes(t.origin)||(t.toolName!==undefined&&!bounded(t.toolName,512))||(t.annotation!==undefined&&t.annotation!=='readOnlyHint:true'))invalid();
  ids.add(t.id);
 }
 if(coverage.httpAuthHints&&coverage.httpAuthHints.httpServers>value.triples.filter(t=>t.action==='network'&&t.origin==='declared').length)invalid();
 const credentialIds=new Set();
 for(const ref of value.credentialRefs){
  if(!record(ref)||!bounded(ref.server,512,0)||!bounded(ref.name,512,0)||!['credential','environment'].includes(ref.kind)||ref.lifetime!=='unknown')invalid();
  if(ref.kind==='credential')credentialIds.add(createHash('sha256').update(`credential:${ref.server}:${ref.name}`).digest('hex').slice(0,16));
 }
 const weights={critical:25,high:15,medium:7,low:2};const fingerprints=new Set();const parts=[];
 for(const f of value.findings){
  if(!record(f)||!fingerprint(f.fingerprint)||fingerprints.has(f.fingerprint)||typeof f.severity!=='string'||!Object.hasOwn(weights,f.severity)||!bounded(f.ruleId,128)||!bounded(f.title,1024)||!bounded(f.owasp,128)||!bounded(f.category,128)||!bounded(f.remediation,2048)||!bounded(f.status,128)||!array(f.steps,2)||!f.steps.length||!f.steps.every(fingerprint)||!record(f.scoreParts)||!integer(f.scoreParts.reach,2)||f.scoreParts.reach!==f.steps.length||!integer(f.scoreParts.capability,100)||!integer(f.scoreParts.credential,100))invalid();
  // The first step of credential-egress is a synthetic credential reference, not a tool triple.
  if(f.steps.some((id,index)=>!ids.has(id)&&!(f.ruleId==='credential-egress'&&index===0&&f.steps.length===2&&credentialIds.has(id))))invalid();
  fingerprints.add(f.fingerprint);parts.push(weights[f.severity]);
 }
 const calculated=Math.min(100,parts.reduce((sum,n)=>sum+n,0));
 if(value.score!==calculated||value.scoreMath!==`min(100, ${parts.join(' + ')||'0'}) = ${calculated}`)invalid();
 return value;
}

// Imported baselines must match the active scanner and must not hydrate raw reports.
// Validate here as well so callers cannot accidentally bypass CLI-equivalent checks.
export function projectBaseline(value){
 const report=validateArtifact(value);
 if(report.rulesVersion!==VERSION)throw Error('Incompatible report versions');
 return {schemaVersion:report.schemaVersion,rulesVersion:report.rulesVersion,score:report.score,fingerprints:report.findings.map(f=>f.fingerprint),truncated:report.coverage.truncated};
}
