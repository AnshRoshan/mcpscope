import {useMemo,useState} from 'react';

export type Finding={fingerprint:string;ruleId:string;title:string;severity:string;steps:string[];remediation:string};
type Triple={id:string;resource:string};
const PAGE_SIZE=25;
const severities=['critical','high','medium','low'] as const;
type Severity=typeof severities[number];
const isSeverity=(value:string):value is Severity=>severities.some(v=>v===value);
const rank=(value:string)=>isSeverity(value)?severities.indexOf(value):severities.length;
const label=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1);
const count=(n:number,singular:string,plural=singular+'s')=>n===1?singular:plural;

// View-only triage over retained, already-redacted report fields. Never mutate, regenerate,
// or filter the underlying review artifact, its score, baseline fingerprints or export.
export default function ConfigFindings({findings,triples,truncated}:{findings:readonly Finding[];triples:readonly Triple[];truncated:boolean}){
 const [query,setQuery]=useState(''),[severity,setSeverity]=useState('all'),[rule,setRule]=useState('all'),[order,setOrder]=useState<'severity'|'report'>('severity'),[page,setPage]=useState(1);
 const index=useMemo(()=>{
  const resources=new Map<string,string>();
  // Keep exactly the original displayed resource lookup semantics (first matching triple).
  for(const t of triples)if(!resources.has(t.id))resources.set(t.id,t.resource);
  const severityCounts=new Map<string,number>(),ruleCounts=new Map<string,number>();
  const rows=findings.map(f=>{
   const path=f.steps.map(id=>resources.get(id)??'Credential reference').join(' → ');
   const sev=isSeverity(f.severity)?f.severity:'other';
   severityCounts.set(sev,(severityCounts.get(sev)??0)+1);ruleCounts.set(f.ruleId,(ruleCounts.get(f.ruleId)??0)+1);
   return {finding:f,path,search:[f.title,f.ruleId,path,f.remediation,f.fingerprint].join('\n').toLowerCase()};
  });
  return {rows,severityCounts,ruleCounts};
 },[findings,triples]);
 const filtered=useMemo(()=>{
  const term=query.trim().toLowerCase();
  const matches=index.rows.filter(({finding:f,search})=>(severity==='all'||(severity==='other'?!isSeverity(f.severity):f.severity===severity))&&(rule==='all'||f.ruleId===rule)&&(!term||search.includes(term)));
  return order==='severity'?matches.sort((a,b)=>rank(a.finding.severity)-rank(b.finding.severity)):matches;
 },[index,query,severity,rule,order]);
 const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),current=Math.min(page,pages),start=(current-1)*PAGE_SIZE,visible=filtered.slice(start,start+PAGE_SIZE);
 const excluded=findings.length-filtered.length,otherPages=filtered.length-visible.length;
 function reset(){setQuery('');setSeverity('all');setRule('all');setOrder('severity');setPage(1);}
 const changed=!!query||severity!=='all'||rule!=='all'||order!=='severity'||current!==1;
 const coverageNote=truncated?'Scan coverage was truncated; additional findings may have been omitted before triage.':'';
 return <div className="content-panel config-findings" role="region" aria-labelledby="config-findings-heading">
  <div className="section-bar"><strong id="config-findings-heading">Rule findings</strong><span>{findings.length} retained</span></div>
  {!findings.length?<div className="inline-empty compact"><strong>No retained rule matches</strong><p>{coverageNote||'No matching indicators were retained.'} This is not evidence that the configuration is safe.</p></div>:<>
   <div className="config-findings-toolbar">
    <div className="config-finding-fields">
     <div className="config-finding-field"><label htmlFor="config-findings-query">Search findings</label><input id="config-findings-query" type="search" placeholder="Rule, resource, fingerprint" maxLength={160} value={query} onChange={e=>{setQuery(e.target.value.slice(0,160));setPage(1);}}/></div>
     <div className="config-finding-field"><label htmlFor="config-findings-severity">Severity</label><select id="config-findings-severity" value={severity} onChange={e=>{setSeverity(e.target.value);setPage(1);}}><option value="all">All severities</option>{severities.map(v=><option key={v} value={v}>{label(v)} ({index.severityCounts.get(v)??0})</option>)}{index.severityCounts.has('other')&&<option value="other">Other ({index.severityCounts.get('other')})</option>}</select></div>
     <div className="config-finding-field"><label htmlFor="config-findings-rule">Rule type</label><select id="config-findings-rule" value={rule} onChange={e=>{setRule(e.target.value);setPage(1);}}><option value="all">All rules</option>{[...index.ruleCounts.keys()].sort().map(v=><option key={v} value={v}>{v} ({index.ruleCounts.get(v)})</option>)}</select></div>
     <div className="config-finding-field"><label htmlFor="config-findings-order">Order</label><select id="config-findings-order" value={order} onChange={e=>{setOrder(e.target.value==='report'?'report':'severity');setPage(1);}}><option value="severity">Highest severity first</option><option value="report">Stored report order</option></select></div>
    </div>
    <p className="panel-note">Filters and order change this view only. Option counts refer to all retained findings; score, baseline and export remain complete for the retained report.</p>
    <div className="config-findings-view">
     <p className="panel-note" role="status" aria-live="polite" aria-atomic="true">{filtered.length?<>Showing {visible.length===1?String(start+1):start+1+'–'+(start+visible.length)} of {filtered.length} {count(filtered.length,'match','matches')}</>:<>Showing 0 of 0 matches</>} · {findings.length} retained. {excluded>0&&<>{excluded} {count(excluded,'finding')} excluded by filters. </>}{otherPages>0&&<>{otherPages} {count(otherPages,'match','matches')} on other pages. </>}</p>
     <button className="button" disabled={!changed} onClick={reset}>Reset findings view</button>
    </div>
    {coverageNote&&<p className="warning-note config-findings-coverage">{coverageNote}</p>}
    {pages>1&&<nav className="config-findings-pagination" aria-label="Findings pages"><button className="button" disabled={current===1} onClick={()=>setPage(current-1)}>Previous findings page</button><span>Page {current} of {pages}</span><button className="button" disabled={current===pages} onClick={()=>setPage(current+1)}>Next findings page</button></nav>}
   </div>
   {visible.length?<div role="list" aria-label="Visible findings">{visible.map(({finding:f,path})=><div className="finding" role="listitem" key={f.fingerprint} data-finding-fingerprint={f.fingerprint}><span className={'severity '+f.severity}>{f.severity}</span><div><strong>{f.title}</strong><p>{path}</p><p>{f.remediation}</p><small className="config-finding-fingerprint">Fingerprint <code>{f.fingerprint}</code></small></div><code>{f.ruleId}</code></div>)}</div>:<div className="inline-empty compact"><strong>No findings match these filters</strong><p>Reset findings view to see all {findings.length} retained findings. The review score and exported evidence have not changed.</p></div>}
  </>}
 </div>;
}
