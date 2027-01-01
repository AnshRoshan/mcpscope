import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture} from '../src/lib/analysis';
const parse=(input:unknown)=>parseCapture(JSON.stringify(input));
const list={jsonrpc:'2.0',id:1,method:'tools/list'};
const emptyResult={jsonrpc:'2.0',id:1,result:{tools:[]}};
const fixture={name:'fixture',inputSchema:{type:'object'}};
test('all explicitly observed empty catalog forms are successful observations',()=>{
  for(const input of [[],{tools:[]},{result:{tools:[]}},emptyResult,[list,emptyResult]]){
    const out=parse(input);assert.equal(out.surfaceObserved,true);assert.equal(out.surfaceCoverage,'observed');assert.deepEqual(out.tools,[]);
  }
});
test('pending, failed and unrelated RPC traffic do not establish a catalog',()=>{
  for(const input of [[list],[list,{jsonrpc:'2.0',id:1,error:{code:-32603,message:'fixture error'}}],[{...list,method:'tools/call'},{...emptyResult,result:{tools:[]}}]]){
    const out=parse(input);assert.equal(out.surfaceObserved,false);assert.equal(out.surfaceCoverage,'unknown');assert.deepEqual(out.tools,[]);assert.equal(out.frames.length,1);
  }
  assert.throws(()=>parse({irrelevant:[]}));
});
test('empty page evidence remains incomplete and pending continuation does not establish a catalog',()=>{
  const cursor='SYNTHETIC_CURSOR';
  const page=parse({tools:[],nextCursor:cursor});assert.equal(page.surfaceObserved,true);assert.equal(page.surfaceCoverage,'pagination-observed');assert.ok(!JSON.stringify(page).includes(cursor));
  const pending=parse({...list,params:{cursor}});assert.equal(pending.surfaceObserved,false);assert.equal(pending.surfaceCoverage,'pagination-observed');
  const terminal=parse([{...list,params:{cursor}},emptyResult]);assert.equal(terminal.surfaceObserved,true);assert.equal(terminal.surfaceCoverage,'pagination-observed');
});
test('repeated empty catalogs and mixed snapshots preserve observed evidence',()=>{
  const repeat=parse([{tools:[]},{tools:[]}]);assert.equal(repeat.surfaceObserved,true);assert.deepEqual(repeat.tools,[]);
  for(const input of [[{tools:[]},{tools:[fixture]}],[{tools:[fixture]},{tools:[]}]]){
    const mixed=parse(input);assert.equal(mixed.surfaceObserved,true);assert.deepEqual(mixed.tools,[fixture]);
  }
});
