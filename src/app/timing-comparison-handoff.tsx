import {useId,useState} from 'react';
import {timingHandoffFilename} from '../lib/timing-comparison-handoff';

export function TimingComparisonHandoff({json}:{json:string}){
 const id=useId(),[feedback,setFeedback]=useState('');
 function download(){
  const url=URL.createObjectURL(new Blob([json],{type:'application/json;charset=utf-8'}));
  try{
   const anchor=document.createElement('a');anchor.href=url;anchor.download=timingHandoffFilename;anchor.click();
   setFeedback('Download requested. Review the JSON before sharing.');
  }catch{
   setFeedback('Download unavailable. You can copy the exact JSON preview manually.');
  }finally{URL.revokeObjectURL(url);}
 }
 return <details className="timing-handoff">
  <summary>Preview aggregate comparison JSON</summary>
  <p id={id+'-scope'}>Before means selected capture A; After means selected capture B. The two labels do not establish chronology. This file contains all retained timing and outcome aggregates, including every duration distribution and unavailable samples, independent of the displayed outcome filter.</p>
  <p className="timing-handoff__caution">No names, identifiers, timestamps or payloads are included. Aggregate counts and timing statistics may still be confidential. Small-sample percentiles can reveal a single recorded duration. Inspect the exact file before sharing.</p>
  <pre tabIndex={0} aria-label="Exact aggregate comparison JSON" aria-describedby={id+'-scope'} className="timing-handoff__preview">{json}</pre>
  <div className="timing-handoff__actions"><button type="button" className="button" onClick={download}>Download aggregate JSON</button><p aria-live="polite">{feedback}</p></div>
 </details>;
}
