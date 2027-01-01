import {useId,useMemo,useState} from 'react';
import {Braces,ChevronDown,ShieldAlert,Search,ChevronLeft,ChevronRight} from 'lucide-react';
import type {Tool,Violation,SurfaceCoverage} from '../lib/analysis';
import {buildToolCatalog,countToolCatalogFilters,filterToolCatalog,pageToolCatalog,toolCatalogFilters,type ToolCatalogFilter,type ToolCatalogRow} from '../lib/tool-catalog';

type Props={tools:readonly Tool[];violations:readonly Violation[];surfaceObserved:boolean;surfaceCoverage:SurfaceCoverage};
const pretty=(value:unknown)=>JSON.stringify(value??null,null,2);

function CatalogEntry({row,open,onToggle}:{row:ToolCatalogRow;open:boolean;onToggle:()=>void}){
 const flags=[
  ...(row.repeatedName?['Repeated name']:[]),
  ...(row.missingInput?['Input schema absent']:[]),
  ...(row.missingOutput?['Output schema absent (optional)']:[]),
 ];
 return <details className="tool-item" open={open} data-definition={row.ordinal+1}>
  <summary onClick={event=>{event.preventDefault();onToggle();}}>
   <span className="tool-icon" aria-hidden="true"><Braces size={16}/></span>
   <span className="tool-main">
    <span className="catalog-entry-meta"><span>Definition #{row.ordinal+1}</span>{flags.map(flag=><span key={flag} className="catalog-entry-flag">{flag}</span>)}</span>
    <strong className="mono">{row.displayName}</strong><small>{row.description}</small>
   </span>
   <span className="catalog-note-count" data-noted={row.notes.length>0}>{row.notes.length?row.notes.length+' '+(row.notes.length===1?'note':'notes'):'No notes reported'}</span>
   <ChevronDown size={16} aria-hidden="true"/>
  </summary>
  {open&&<div className="tool-expanded">
   {row.notes.length?row.notes.map((note,index)=><div className="violation" key={index}><ShieldAlert size={16} aria-hidden="true"/><div><strong>{note.rule}</strong><code>{note.path}</code><p>{note.message}</p></div></div>):<p className="panel-note">No definition inspection notes recorded. This does not establish schema conformance, identity or safe execution.</p>}
   <div className="schema-grid">
    <div><label>INPUT SCHEMA{row.missingInput?' (not supplied)':''}</label><pre>{pretty(row.tool.inputSchema)}</pre></div>
    <div><label>OUTPUT SCHEMA{row.missingOutput?' (not supplied; optional)':''}</label><pre>{pretty(row.tool.outputSchema)}</pre></div>
   </div>
  </div>}
 </details>;
}

/** Bounded local view over the original retained tool surface; never edits observations. */
export default function ToolCatalog({tools,violations,surfaceObserved,surfaceCoverage}:Props){
 const id=useId(),[query,setQuery]=useState(''),[filter,setFilter]=useState<ToolCatalogFilter>('all'),[page,setPage]=useState(0),[openOrdinal,setOpenOrdinal]=useState<number|null>(null);
 const {rows,unattributedNotes}=useMemo(()=>buildToolCatalog(tools,violations),[tools,violations]);
 const counts=useMemo(()=>countToolCatalogFilters(rows),[rows]);
 const matching=useMemo(()=>filterToolCatalog(rows,filter,query),[rows,filter,query]);
 const view=pageToolCatalog(matching,page),hasFilter=filter!=='all'||!!query;
 const helpId=id+'-help',filterId=id+'-filter',searchId=id+'-search',pageId=id+'-page';
 return <section className="content-panel catalog-panel" aria-labelledby={id}>
  <div className="section-bar"><strong id={id}>Tool surface</strong><span>{rows.length} retained definitions · {violations.length} inspection notes</span></div>
  <p className="catalog-scope-note">Definition entries are observations, not unique or current tools. Repeated names may be historical versions. A single label or no inspection notes does not prove identity, conformance or authorization.</p>
  {surfaceCoverage!=='observed'&&<p className="heuristic-note">{surfaceCoverage==='pagination-observed'?'Pagination observed;':'Surface coverage unavailable;'} a complete tool catalog is not established.</p>}
  {unattributedNotes>0&&<p className="warning-note">{unattributedNotes} inspection {unattributedNotes===1?'note could':'notes could'} not be attributed to a retained definition index. The full note count is retained; review the redacted capture export.</p>}
  {rows.length>0?<>
   <div className="catalog-controls">
    <div><label htmlFor={searchId}>Search unmasked names</label><div className="catalog-search"><Search size={15} aria-hidden="true"/><input id={searchId} type="search" value={query} maxLength={200} aria-describedby={helpId} placeholder="Find retained tool name" onChange={e=>{setQuery(e.target.value);setPage(0);}}/></div></div>
    <div><label htmlFor={filterId}>Definition filter</label><select id={filterId} value={filter} aria-describedby={helpId} onChange={e=>{setFilter(toolCatalogFilters.find(option=>option.value===e.target.value)?.value??'all');setPage(0);}}>
     {toolCatalogFilters.map(option=><option key={option.value} value={option.value}>{option.label} ({counts[option.value]})</option>)}
    </select></div>
    <button className="button" type="button" aria-disabled={!hasFilter} onClick={()=>{if(hasFilter){setQuery('');setFilter('all');setPage(0);}}}>Clear catalog view</button>
   </div>
   <p className="catalog-filter-help" id={helpId}>Search matches retained unmasked names only; masked identities can be found with the filter. Filter counts cover all retained entries. Missing output schemas are optional, not failures.</p>
   <p role="status" aria-atomic="true" className="catalog-position">{matching.length?'Showing '+view.from+'–'+view.to+' of '+matching.length+' matching entries':'No matching definitions'} · {rows.length} retained · Page {view.page+1} of {view.pages}</p>
   {openOrdinal!==null&&!view.items.some(row=>row.ordinal===openOrdinal)&&<p className="catalog-filter-help">Selected definition #{openOrdinal+1} is outside this view. Its details reopen when you return to it.</p>}
   {view.items.length?<div className="tool-list">{view.items.map(row=><CatalogEntry key={row.ordinal} row={row} open={openOrdinal===row.ordinal} onToggle={()=>setOpenOrdinal(previous=>previous===row.ordinal?null:row.ordinal)}/>)}</div>:<div className="inline-empty"><Search size={20}/><strong>No matching definitions</strong><p>Change the name search, filter or clear the catalog view; retained definitions are unchanged.</p></div>}
   {view.pages>1&&<div className="catalog-pagination" aria-label="Tool catalog pagination">
    <button type="button" className="button" aria-disabled={view.page===0} onClick={()=>{if(view.page>0)setPage(view.page-1);}}><ChevronLeft size={14} aria-hidden="true"/> Previous page</button>
    <label htmlFor={pageId}>Catalog page</label><select id={pageId} value={view.page+1} onChange={e=>setPage(Number(e.target.value)-1)}>{Array.from({length:view.pages},(_,i)=><option key={i} value={i+1}>{i+1} of {view.pages}</option>)}</select>
    <button type="button" className="button" aria-disabled={view.page===view.pages-1} onClick={()=>{if(view.page<view.pages-1)setPage(view.page+1);}}>Next page <ChevronRight size={14} aria-hidden="true"/></button>
   </div>}
  </>:<div className="inline-empty"><Braces size={20}/><strong>{surfaceObserved?'Observed empty tool catalog':'No tools/list surface found'}</strong><p>{surfaceObserved?'The observed tool list contains no definitions. You can pin it for comparison; absence is not proof of a complete catalog.':'Import a tools/list response to validate definitions and pin a snapshot.'}</p></div>}
 </section>;
}