import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,parseRecordedScope} from '../src/lib/analysis';
import {normalizeMcporterRecording} from '../src/lib/mcporter';
import {summarizeToolMetrics} from '../src/lib/metrics';
import {compareSurfaces} from '../src/lib/surface';
const tool=(name:string,type='integer')=>({name,inputSchema:{type:'object',properties:{value:{type}}}});
const a='sk-SYNTHETIC_TOOL_A_1234',b='sk-SYNTHETIC_TOOL_B_1234';
const call=(id:number,name:string)=>[{jsonrpc:'2.0',id,method:'tools/call',params:{name}},{jsonrpc:'2.0',id,result:{content:[]}}];
const parse=(rows:object[])=>parseCapture(JSON.stringify(rows));
const recorded=(rows:object[])=>parseRecordedScope(normalizeMcporterRecording(rows.map((row,index)=>JSON.stringify({...row,_meta:{dir:index%2?'recv':'send',server:'fictional',ts:'2026-05-16T12:00:00.000Z'}})).join('\n')).scopes[0]);
test('generic and recorded masked calls stay in traffic but are never grouped as one tool',()=>{
 for(const read of [parse,recorded]){
  const out=read([...call(1,a),...call(2,b),...call(3,'ordinary')]);assert.equal(out.frames.length,3);assert.equal(out.frames[0].toolName,'[REDACTED]');assert.equal(out.frames[1].toolName,'[REDACTED]');
  const metrics=summarizeToolMetrics(out.frames);assert.equal(metrics.length,1);assert.equal(metrics[0].tool,'ordinary');assert.equal(metrics[0].calls,1);assert.equal(metrics[0].matched,1);
 }
});
test('literal and embedded masking markers, even unmatched, do not enter per-tool metrics',()=>{
 const out=parse([...call(1,'[REDACTED]'),{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'prefix_[REDACTED]_suffix'}},{jsonrpc:'2.0',method:'tools/call',params:{name:'ordinary'}}]);
 assert.equal(out.frames.length,3);assert.equal(out.frames[1].status,'pending');assert.deepEqual(summarizeToolMetrics(out.frames),[]);
});
const compare=(before:ReturnType<typeof tool>[],after:ReturnType<typeof tool>[])=>compareSurfaces(parseCapture(JSON.stringify({tools:before})).tools,parseCapture(JSON.stringify({tools:after})).tools);
function assertAmbiguous(changes:ReturnType<typeof compareSurfaces>,before:number,after:number){
 const item=changes.find(c=>c.tool==='[REDACTED]');assert.ok(item);assert.equal(item.kind,'ambiguous');assert.equal(item.breaking,false);assert.match(item.detail,new RegExp(`${before} before / ${after} after`));
 assert.equal(changes.filter(c=>c.tool.includes('[REDACTED]')).length,1);
}
test('equal masked labels across snapshots cannot be matched to confirm unchanged or precise schema drift',()=>{
 const same=compare([tool(a)],[tool(b)]);assertAmbiguous(same,1,1);assert.equal(same.length,1);
 const drift=compare([tool(a)],[tool(b,'string')]);assertAmbiguous(drift,1,1);assert.equal(drift.length,1);
});
test('masked-only additions/removals and embedded/literal placeholders produce one explicit uncertainty row',()=>{
 const before=compare([tool('prefix_'+a),tool('[REDACTED]')],[]);assertAmbiguous(before,2,0);assert.equal(before.length,1);
 const after=compare([],[tool('prefix_[REDACTED]_suffix')]);assertAmbiguous(after,0,1);assert.equal(after.length,1);
 const literal=compare([tool('[REDACTED]')],[tool('[REDACTED]')]);assertAmbiguous(literal,1,1);assert.equal(literal.length,1);
});
test('ordinary added/removed/schema drift and unchanged identity remain visible beside unknown masked identities',()=>{
 const changes=compare([tool(a),tool('ordinary'),tool('gone'),tool('same')],[tool(b),tool('ordinary','string'),tool('added'),tool('same')]);assertAmbiguous(changes,1,1);
 assert.ok(changes.some(c=>c.tool==='gone'&&c.kind==='removed'&&c.breaking));assert.ok(changes.some(c=>c.tool==='added'&&c.kind==='added'&&!c.breaking));assert.ok(changes.some(c=>c.tool==='ordinary'&&c.kind==='schema'&&c.breaking));assert.ok(!changes.some(c=>c.tool==='same'));
});

test('all generated marker shapes are excluded from per-tool group identity',()=>{
 for(const read of [parse,recorded]){
  const out=read([...call(1,'[REDACTED KEY 2]'),...call(2,'prefix_[REDACTED KEY]_suffix'),...call(3,'ordinary')]);
  assert.deepEqual(summarizeToolMetrics(out.frames).map(x=>x.tool),['ordinary']);
 }
});
