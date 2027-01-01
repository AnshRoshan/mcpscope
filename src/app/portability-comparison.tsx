import {useState} from 'react';
import {PORTABILITY_HINTS,type PortabilityReport} from '../../tools/client-portability.mjs';
import {comparePortabilitySnapshots,projectPortabilitySnapshot,type PortabilitySnapshot} from '../../tools/portability-comparison.mjs';

const hints=new Map(PORTABILITY_HINTS.map(h=>[h.code,h.guidance]));
type Pinned={snapshot:PortabilitySnapshot;run:number};
const observationLabel=(n:number)=>n===1?'1 server declaration':n+' server declarations';
function HintLabel({code}:{code:string}){return <><strong>{code}</strong><small>{hints.get(code)}</small></>}
export default function PortabilityComparison({current,run}:{current:PortabilityReport|null;run:number}){
 const [before,setBefore]=useState<Pinned|null>(null),[after,setAfter]=useState<Pinned|null>(null),[status,setStatus]=useState(''),[error,setError]=useState('');
 if(!current&&!before)return null;
 function pin(side:'before'|'after'){
  if(!current||(side==='after'&&(!before||before.run===run)))return;
  try{
   const entry={snapshot:projectPortabilitySnapshot(current),run};
   if(side==='before'){setBefore(entry);setAfter(null);setStatus('Before preflight pinned. Check a second sanitized JSON draft, then select it as after.');}
   else{setAfter(entry);setStatus('Count-only comparison ready.');}
   setError('');
  }catch{setError('The current portability preflight cannot be pinned as comparable count evidence.');}
 }
 const comparison=before&&after?comparePortabilitySnapshots(before.snapshot,after.snapshot):null;
 const fileRows=comparison?.fileHints.filter(h=>h.beforePresent||h.afterPresent)??[],serverRows=comparison?.serverHints.filter(h=>h.beforeCount||h.afterCount)??[];
 function download(){
  if(!comparison)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(comparison,null,2)+'\n'],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='mcpscope-portability-comparison.json';a.click();URL.revokeObjectURL(url);
 }
 function clear(){setBefore(null);setAfter(null);setStatus('');setError('');}
 return <section className="panel config-summary portability-comparison" aria-labelledby="portability-comparison-heading">
  <h2 id="portability-comparison-heading">Compare two Copilot preflights</h2>
  <p className="panel-note">Pin the counts from one independently supplied JSON draft as before, then run the same portability check on a second draft and select it as after. Only pinned counts stay in this tab. The editable JSON draft remains in the editor until changed, cleared or scanned; this comparison makes no requests or conversions. Both checks use the same common portable Copilot JSON subset.</p>
  <div className="config-actions">
   <button className="button" disabled={!current||before?.run===run} onClick={()=>pin('before')}>{before?'Replace before preflight':'Pin current preflight as before'}</button>
   {before&&<button className="button" disabled={!current||before.run===run||after?.run===run} onClick={()=>pin('after')}>{after?'Replace after preflight':'Use current preflight as after'}</button>}
   {before&&<button className="button" onClick={clear}>Clear portability comparison</button>}
  </div>
  <p className="panel-note" role="status" aria-live="polite">{status}</p>
  {error&&<p role="alert" className="error-banner">{error}</p>}
  {before&&<div className="portability-comparison-pins" aria-label="Pinned portability evidence">
   <div><span>BEFORE</span><strong>{before.snapshot.inputMapping}</strong><small>{observationLabel(before.snapshot.serverCount)} · {before.snapshot.status==='review-needed'?'Review needed':'No listed differences'}</small></div>
   <div><span>AFTER</span>{after?<><strong>{after.snapshot.inputMapping}</strong><small>{observationLabel(after.snapshot.serverCount)} · {after.snapshot.status==='review-needed'?'Review needed':'No listed differences'}</small></>:<small>No after preflight selected.</small>}</div>
  </div>}
  {comparison&&<section aria-label="Count-only portability comparison results">
   <p className="warning-note">{comparison.boundary}</p>
   {comparison.before.serverCount!==comparison.after.serverCount&&<p className="panel-note">Different server denominators: {comparison.before.serverCount} before, {comparison.after.serverCount} after. Compare the counts in that context.</p>}
   <h3>File-level hints</h3>
   {fileRows.length>0?<table className="portability-hint-table" aria-label="File-level hint presence"><thead><tr><th scope="col">Hint</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>{fileRows.map(h=><tr key={h.code}><th scope="row"><HintLabel code={h.code}/></th><td>{h.beforePresent?'Listed':'Not listed'}</td><td>{h.afterPresent?'Listed':'Not listed'}</td></tr>)}</tbody></table>:<p className="panel-note">No file-level hint was listed in either preflight.</p>}
   <h3>Server-level hints</h3>
   {serverRows.length>0?<table className="portability-hint-table" aria-label="Server-level hint counts"><thead><tr><th scope="col">Hint</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead><tbody>{serverRows.map(h=><tr key={h.code}><th scope="row"><HintLabel code={h.code}/></th><td>{h.beforeCount} of {comparison.before.serverCount}</td><td>{h.afterCount} of {comparison.after.serverCount}</td><td>{h.delta>0?'+':''}{h.delta}</td></tr>)}</tbody></table>:<p className="panel-note">No server-level hint was listed in either preflight.</p>}
   <p className="panel-note">Showing {fileRows.length} file-level and {serverRows.length} server-level hint groups listed on either side; the complete export includes all fixed categories, including no listed match. A server may contribute to multiple groups. Keep original policy controls and verify the destination separately.</p>
   <div className="config-actions"><button className="button" onClick={download}>Download count-only portability comparison</button></div>
   <p className="panel-note">Inspect aggregate counts before sharing. This report is not a configuration, static review artifact, Codex inventory, or saved risk baseline.</p>
  </section>}
 </section>;
}
