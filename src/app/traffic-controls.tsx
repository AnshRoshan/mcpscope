import type {RefObject} from 'react';
import {Search} from 'lucide-react';
import {minMillis,trafficFacetCount,type TrafficFacets,type TrafficOrder,type TrafficTiming} from '../lib/traffic-view';

type Props={query:string;setQuery:(v:string)=>void;fields:TrafficFacets;setFields:(f:TrafficFacets)=>void;clear:()=>void;
  choices:{statuses:string[];tools:string[][]};searchRef:RefObject<HTMLInputElement|null>;visible:number;total:number};

export default function TrafficControls({query,setQuery,fields,setFields,clear,choices,searchRef,visible,total}:Props){
  const count=trafficFacetCount(fields);
  const invalid=fields.timing==='minimum' && minMillis(fields.minimum)===null;
  return <div className="traffic-controls">
    <div className="table-toolbar"><div className="search-wrap"><Search size={15}/><input ref={searchRef} value={query} onChange={e=>setQuery(e.target.value)} maxLength={512} placeholder="Filter: method:tools/call  tool:search  status:error" aria-label="Filter traffic"/><kbd>/</kbd></div>
      <span className="row-count" role="status" aria-live="polite">{visible} / {total} rows</span></div>
    <details className="traffic-facets"><summary>Filters and order{count>0?' ('+count+' active)':''}</summary>
      <div className="traffic-facet-grid"><div><label htmlFor="traffic-status">Status</label><select id="traffic-status" value={fields.status} onChange={e=>setFields({...fields,status:e.target.value})}><option value="">All statuses</option>{choices.statuses.map(s=><option key={s} value={s}>{s}</option>)}</select></div>
      <div><label htmlFor="traffic-tool">Tool or target</label><select id="traffic-tool" value={fields.tool} onChange={e=>setFields({...fields,tool:e.target.value})}><option value="">All tools and targets</option>{choices.tools.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></div>
      <div><label htmlFor="traffic-timing">Timing evidence</label><select id="traffic-timing" value={fields.timing} onChange={e=>setFields({...fields,timing:e.target.value as TrafficTiming})}><option value="all">Any timing</option><option value="observed">Observed duration</option><option value="missing">Duration unavailable</option><option value="minimum">At least a duration</option></select></div>
      {fields.timing==='minimum'&&<div><label htmlFor="traffic-minimum">Minimum milliseconds</label><input id="traffic-minimum" inputMode="decimal" maxLength={17} value={fields.minimum} aria-invalid={invalid||undefined} aria-describedby={invalid?'traffic-min-help':undefined} onChange={e=>setFields({...fields,minimum:e.target.value})}/></div>}
      <div><label htmlFor="traffic-order">Row order</label><select id="traffic-order" value={fields.order} onChange={e=>setFields({...fields,order:e.target.value as TrafficOrder})}><option value="recorded">Recorded order</option><option value="slowest">Slowest first</option><option value="fastest">Fastest first</option></select></div></div>
      {invalid&&<p id="traffic-min-help" role="status">Enter 0 to 1,000,000,000,000 ms, with up to three decimal places. No rows are shown until the value is valid.</p>}
      <div className="traffic-facet-note"><span>Timings come from this recording. Missing durations sort last, not as zero. Filters change this view only, not the export.</span><button type="button" className="text-button" disabled={!count&&!query} onClick={clear}>Reset traffic view</button></div>
    </details>
  </div>;
}
