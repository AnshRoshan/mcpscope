import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildToolCatalog,countToolCatalogFilters,filterToolCatalog,pageToolCatalog,TOOL_CATALOG_PAGE_SIZE,type ToolCatalogFilter} from '../src/lib/tool-catalog';
import type {Tool,Violation} from '../src/lib/analysis';

test('catalog retains original ordinals and associates definition inspection notes by path, never name',()=>{
 const tools:Tool[]=[
  {name:'duplicate',inputSchema:{type:'object'}},
  {name:'duplicate',outputSchema:{type:'invalid'}},
  {name:'read_[REDACTED KEY 2]_fictional',inputSchema:{type:'object'}},
  {name:'read_[REDACTED KEY 2]_fictional',inputSchema:{type:'object'}},
  {name:'FictionalUnique',inputSchema:false,outputSchema:null},
  {name:''},
 ];
 const note=(path:string,tool='duplicate'):Violation=>({tool,path,rule:'FICTITIOUS',message:'Fictional note'});
 const violations=[note('/tools/0/name'),note('/tools/1/name'),note('/tools/1/outputSchema'),note('/tools/2/name'),note('/tools/99/name'),note('/tools/01/name'),note('/unknown','FictionalUnique')];
 const {rows,unattributedNotes}=buildToolCatalog(tools,violations);
 assert.equal(unattributedNotes,3);
 assert.deepEqual(rows.map(row=>row.notes.length),[1,2,1,0,0,0]);
 assert.equal(rows[0].notes[0].path,'/tools/0/name');assert.equal(rows[1].notes[1].path,'/tools/1/outputSchema');
 assert.equal(rows[2].displayName,'Masked name (identity unknown)');assert.equal(rows[3].displayName,'Masked name (identity unknown)');
 assert.equal(rows[4].missingInput,false);assert.equal(rows[4].missingOutput,false,'explicit null is supplied evidence, not a missing field');
 const ordinals=(filter:ToolCatalogFilter,query='')=>filterToolCatalog(rows,filter,query).map(row=>row.ordinal);
 assert.deepEqual(ordinals('all'),[0,1,2,3,4,5]);
 assert.deepEqual(ordinals('repeated'),[0,1]);
 assert.deepEqual(ordinals('masked'),[2,3]);
 assert.deepEqual(ordinals('unique'),[4]);
 assert.deepEqual(ordinals('unnamed'),[5]);
 assert.deepEqual(ordinals('missing-input'),[1,5]);
 assert.deepEqual(ordinals('missing-output'),[0,2,3,5]);
 assert.deepEqual(ordinals('notes'),[0,1,2]);
 assert.deepEqual(ordinals('all','fictionalunique'),[4]);
 assert.deepEqual(ordinals('all','read_'),[],'masked retained names never enter name search');
 assert.deepEqual(ordinals('repeated','FictionalUnique'),[],'search and filter combine');
 assert.deepEqual(countToolCatalogFilters(rows),{all:6,unique:1,repeated:2,masked:2,unnamed:1,'missing-input':2,'missing-output':4,notes:3});
 assert.equal(rows[1].tool,tools[1],'catalog details retain the exact supplied definition');
});

test('bounded catalog pages never change the input order or original observation indices',()=>{
 const rows=buildToolCatalog(Array.from({length:1000},(_,i)=>({name:'fictional_'+i,inputSchema:{type:'object'}})),[]).rows;
 const first=pageToolCatalog(rows,0),last=pageToolCatalog(rows,99);
 assert.equal(TOOL_CATALOG_PAGE_SIZE,25);
 assert.equal(first.pages,40);assert.equal(first.items.length,25);assert.equal(first.from,1);assert.equal(first.to,25);
 assert.equal(last.page,39);assert.equal(last.from,976);assert.equal(last.to,1000);assert.equal(last.items.at(-1)?.ordinal,999);
 const matches=filterToolCatalog(rows,'unique','fictional_999'),filtered=pageToolCatalog(matches,39);
 assert.equal(filtered.page,0);assert.equal(filtered.items[0].ordinal,999);assert.equal(filtered.from,1);assert.equal(filtered.to,1);
 const empty=pageToolCatalog([],999);assert.equal(empty.items.length,0);assert.equal(empty.from,0);assert.equal(empty.to,0);
 assert.equal(rows.length,1000);
});