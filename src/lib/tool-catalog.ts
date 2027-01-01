import type {Tool,Violation} from './analysis';
import {hasMaskedMarker} from './redaction.mjs';

export const TOOL_CATALOG_PAGE_SIZE=25;
export const toolCatalogFilters=[
 {value:'all',label:'All retained entries'},
 {value:'unique',label:'Single unmasked name'},
 {value:'repeated',label:'Repeated unmasked name'},
 {value:'masked',label:'Masked name'},
 {value:'unnamed',label:'Unnamed entry'},
 {value:'missing-input',label:'Input schema absent'},
 {value:'missing-output',label:'Output schema absent'},
 {value:'notes',label:'Definition inspection notes'},
] as const;
export type ToolCatalogFilter=typeof toolCatalogFilters[number]['value'];
export type ToolCatalogRow={
 ordinal:number;tool:Tool;displayName:string;searchName:string;description:string;
 uniqueName:boolean;repeatedName:boolean;maskedName:boolean;unnamed:boolean;
 missingInput:boolean;missingOutput:boolean;notes:readonly Violation[];
};

function retainedName(tool:Tool):string{
 return typeof tool.name==='string'&&tool.name.trim()?tool.name:'';
}
/** Attribute inspection notes only through the retained definition index in the
 * worker-issued path. Matching labels cannot establish identity or attribution. */
export function buildToolCatalog(tools:readonly Tool[],violations:readonly Violation[]){
 const counts=new Map<string,number>(),notesByOrdinal=new Map<number,Violation[]>();
 for(const tool of tools){const name=retainedName(tool);if(name&&!hasMaskedMarker(name))counts.set(name,(counts.get(name)??0)+1);}
 let unattributedNotes=0;
 for(const note of violations){
  const match=typeof note.path==='string'?/^\/tools\/(0|[1-9]\d{0,3})(?:\/|$)/.exec(note.path):null;
  const ordinal=match?Number(match[1]):-1;
  if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>=tools.length){unattributedNotes++;continue;}
  let notes=notesByOrdinal.get(ordinal);
  if(!notes)notesByOrdinal.set(ordinal,notes=[]);notes.push(note);
 }
 const rows:ToolCatalogRow[]=tools.map((tool,ordinal)=>{
  const name=retainedName(tool),maskedName=hasMaskedMarker(name),unnamed=!name;
  const uniqueName=!!name&&!maskedName&&counts.get(name)===1;
  const repeatedName=!!name&&!maskedName&&(counts.get(name)??0)>1;
  return {
   ordinal,tool,displayName:maskedName?'Masked name (identity unknown)':name||'Unnamed tool #'+(ordinal+1),
   searchName:maskedName?'':name.toLowerCase(),
   description:maskedName?'A redaction marker prevents name attribution.':typeof tool.description==='string'&&tool.description?tool.description:'No description supplied',
   uniqueName,repeatedName,maskedName,unnamed,missingInput:tool.inputSchema===undefined,
   missingOutput:tool.outputSchema===undefined,notes:notesByOrdinal.get(ordinal)??[],
  };
 });
 return {rows,unattributedNotes};
}
function matches(row:ToolCatalogRow,filter:ToolCatalogFilter):boolean{
 switch(filter){
  case 'all':return true;
  case 'unique':return row.uniqueName;
  case 'repeated':return row.repeatedName;
  case 'masked':return row.maskedName;
  case 'unnamed':return row.unnamed;
  case 'missing-input':return row.missingInput;
  case 'missing-output':return row.missingOutput;
  case 'notes':return row.notes.length>0;
 }
}
export function countToolCatalogFilters(rows:readonly ToolCatalogRow[]):Record<ToolCatalogFilter,number>{
 const counts:Record<ToolCatalogFilter,number>={all:rows.length,unique:0,repeated:0,masked:0,unnamed:0,'missing-input':0,'missing-output':0,notes:0};
 for(const row of rows)for(const {value} of toolCatalogFilters)if(value!=='all'&&matches(row,value))counts[value]++;
 return counts;
}
export function filterToolCatalog(rows:readonly ToolCatalogRow[],filter:ToolCatalogFilter,query:string){
 const term=query.trim().toLowerCase();
 return rows.filter(row=>matches(row,filter)&&(!term||row.searchName.includes(term)));
}
export function pageToolCatalog(rows:readonly ToolCatalogRow[],requestedPage:number){
 const pages=Math.max(1,Math.ceil(rows.length/TOOL_CATALOG_PAGE_SIZE));
 const page=Math.max(0,Math.min(Number.isInteger(requestedPage)?requestedPage:0,pages-1));
 const offset=page*TOOL_CATALOG_PAGE_SIZE,items=rows.slice(offset,offset+TOOL_CATALOG_PAGE_SIZE);
 return {page,pages,items,from:items.length?offset+1:0,to:offset+items.length};
}