import {validateArtifact} from './artifact.mjs';
const levels=['critical','high','medium','low'];
const severityCounts=report=>Object.fromEntries(levels.map(level=>[level,report.findings.filter(f=>f.severity===level).length]));

// Deliberately derive a count-only projection. Fingerprints are used solely to
// compare membership; neither hashes nor arbitrary supplied version labels,
// titles, names, scope strings, credentials, or artifact metadata are emitted.
export function projectComparisonBrief(beforeValue,afterValue){
 const before=validateArtifact(beforeValue),after=validateArtifact(afterValue);
 if(before.schemaVersion!==after.schemaVersion||before.rulesVersion!==after.rulesVersion)throw Error('Incompatible report versions');
 const a=new Map(before.findings.map(f=>[f.fingerprint,f.severity]));
 const b=new Map(after.findings.map(f=>[f.fingerprint,f.severity]));
 let onlyBefore=0,onlyAfter=0,both=0,severityDiffers=0;
 for(const [key,level] of a){if(b.has(key)){both++;if(b.get(key)!==level)severityDiffers++;}else onlyBefore++;}
 for(const key of b.keys())if(!a.has(key))onlyAfter++;
 function side(report){
  const h=report.coverage.httpAuthHints,t=report.coverage.toolSelection;
  return {
   score:report.score,findings:report.findings.length,severity:severityCounts(report),
   declarations:report.triples.length,inferredServers:report.coverage.inferredServers,
   environmentReferences:report.credentialRefs.length,truncated:report.coverage.truncated,
   http:h?{servers:h.httpServers,headerServers:h.headerServers,headerEntries:h.headerEntries,oauthHints:h.oauthHintServers,oidcRequested:h.oidcRequestedServers}:null,
   selectors:t?{wildcardServers:t.wildcardServers,namedServers:t.namedServers,namedEntries:t.namedEntries}:null
  };
 }
 return {before:side(before),after:side(after),onlyBefore,onlyAfter,both,severityDiffers,coverageLimited:before.coverage.truncated||after.coverage.truncated};
}
const delta=(a,b)=>b-a>0?'+'+(b-a):String(b-a);
const countText=value=>value===null?'Not reported':String(value);
const row=(label,a,b,showDelta=true)=>`<tr><th scope="row">${label}</th><td>${countText(a)}</td><td>${countText(b)}</td><td>${showDelta&&a!==null&&b!==null?delta(a,b):'—'}</td></tr>`;
const trow=(label,a,b,showDelta=false)=>row(label,a,b,showDelta);
const table=(id,body)=>`<table aria-labelledby="${id}"><thead><tr><th scope="col">Reported measure</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Delta</th></tr></thead><tbody>${body}</tbody></table>`;
export function renderComparisonBrief(beforeValue,afterValue){
 const p=projectComparisonBrief(beforeValue,afterValue),a=p.before,b=p.after;
 const coverageState=x=>x?'Truncated':'No omission reported';
 const authRows=[
  ['HTTP declarations','servers'],['HTTP servers with headers','headerServers'],['Header entries','headerEntries'],['OAuth-related settings','oauthHints'],['OIDC requested','oidcRequested']
 ].map(([label,key])=>row(label,a.http?.[key]??null,b.http?.[key]??null)).join('');
 const selectRows=[['Wildcard filter servers','wildcardServers'],['Named-filter servers','namedServers'],['Named-filter entries','namedEntries']].map(([label,key])=>row(label,a.selectors?.[key]??null,b.selectors?.[key]??null)).join('');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>MCPscope | Static review comparison brief</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;color:#182631;background:#edf3f5;font:14px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:880px;margin:auto;padding:clamp(14px,4vw,34px)}h1{font-size:clamp(22px,4vw,32px);margin:0}h2{font-size:18px;margin:0 0 8px}p{margin:6px 0}
.kicker{font-weight:700;text-transform:uppercase;letter-spacing:.09em;color:#355c64;font-size:12px}
section{background:white;border:1px solid #cbd5d8;border-radius:7px;margin:12px 0;padding:14px}.notice{background:#fff4de;border-left:4px solid #975d0e;color:#553606}
table{border-collapse:collapse;width:100%;table-layout:fixed;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:6px 3px;border-bottom:1px solid #dce4e6;overflow-wrap:anywhere;vertical-align:top}
th:first-child{text-align:left;width:43%}thead th{font-weight:750;color:#35545d}tbody th{font-weight:550}
.summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(124px,100%),1fr));gap:8px;margin:8px 0}
.summary div{background:#f0f5f6;border:1px solid #cbd5d8;border-radius:5px;padding:8px}dt{font-weight:600}dd{margin:3px 0 0;font-weight:750;font-size:1.5em}
.muted,footer{color:#415965;font-size:.88em}footer{border-top:1px solid #cbd5d8;padding:8px 0}ul{padding-left:20px;margin:8px 0}
@media print{@page{margin:12mm}body{color:#121820;background:white;font:9pt/1.3 system-ui,sans-serif}main{max-width:none;padding:0}h1{font-size:18pt}h2{font-size:12pt;break-after:avoid}section{margin:5pt 0;padding:7pt;break-inside:avoid;border-radius:0}.notice,.summary div{background:white;color:#121820}.summary{grid-template-columns:repeat(4,minmax(0,1fr))}th,td{padding:3pt 2pt}dd{font-size:12pt}.muted,footer{color:#293940}}
</style></head><body><main>
<header><p class="kicker">MCPscope · Blastmap · Count-only comparison · Format 1</p><h1>Static review comparison brief</h1><p>Two user-supplied configuration artifacts in the specified before/after order. Supplied schema and rules labels match; authenticity and shared configuration identity are not established.</p></header>
<section class="${p.coverageLimited?'notice':''}" aria-labelledby="coverage"><h2 id="coverage">Coverage first</h2>
<p><strong>${p.coverageLimited?'Truncation reported: comparison is incomplete.':'No omitted distinct finding reported by either artifact.'}</strong> Even when not truncated, these are retained heuristic findings, not complete runtime evidence.</p>
${table('coverage',trow('Finding coverage',coverageState(a.truncated),coverageState(b.truncated))+row('Declaration triples',a.declarations,b.declarations)+row('Inferred server declarations',a.inferredServers,b.inferredServers)+row('Environment reference entries',a.environmentReferences,b.environmentReferences))}
</section>
<section aria-labelledby="overlap"><h2 id="overlap">Retained finding overlap</h2>
<dl class="summary"><div><dt>Only before</dt><dd>${p.onlyBefore}</dd></div><div><dt>In both</dt><dd>${p.both}</dd></div><div><dt>Only after</dt><dd>${p.onlyAfter}</dd></div><div><dt>Severity differs within overlap</dt><dd>${p.severityDiffers}</dd></div></dl>
<p>Membership compares retained finding fingerprints internally, without exposing them. Only-before does not establish remediation; only-after does not establish a newly introduced vulnerability. Shared fingerprints do not prove identity or identical evidence.</p></section>
<section aria-labelledby="severity"><h2 id="severity">Retained severity &amp; priority</h2>
${table('severity',levels.map(level=>row(level[0].toUpperCase()+level.slice(1),a.severity[level],b.severity[level])).join('')+row('Findings retained',a.findings,b.findings)+row('Heuristic priority / 100',a.score,b.score))}
<p class="muted">Delta is after minus before. Priority is a capped sum of heuristic weights, not a risk probability or a measured improvement. Retained severity counts may change even when priority is saturated.</p></section>
<section aria-labelledby="hints"><h2 id="hints">Optional declaration metadata</h2>
${table('hints',authRows+selectRows)}
<p class="muted">Not reported means missing optional evidence, not zero. Headers may be unrelated to authentication; filters are not observed tools. Actual credentials, authentication, permissions and client policy were not checked.</p></section>
<section aria-labelledby="actions"><h2 id="actions">Review next</h2><ul>
<li>Confirm both artifacts refer to the intended configurations and comparable review inputs before acting.</li>
${p.coverageLimited?'<li>Review truncated evidence privately; absent fingerprints cannot prove removal.</li>':''}
${p.severityDiffers?'<li>Review discrepancies in supplied severity labels for shared fingerprints; no underlying rule change is established.</li>':''}
<li>Inspect the original detailed artifacts with authorized reviewers and verify actual permissions and remediation separately.</li></ul></section>
<footer>No source names, raw fingerprints, version labels, tool/resource identities, paths, credential references or finding text are included. Even counts may reveal confidential operational information. Inspect this brief and any printed copy; it is not security certification, authorization verification or proof that an exploit occurred.</footer>
</main></body></html>`;
}
