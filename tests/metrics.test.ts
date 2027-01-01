import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture} from '../src/lib/analysis';
import {summarizeToolMetrics} from '../src/lib/metrics';
const measure=(messages:unknown[])=>summarizeToolMetrics(parseCapture(JSON.stringify(messages)).frames)[0];
const req=(id:number)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'fixture'}});
test('unmatched calls never contribute synthetic response bytes or timing',()=>{const m=measure([req(1),req(2),{jsonrpc:'2.0',id:2,result:{count:1}}]);assert.equal(m.calls,2);assert.equal(m.matched,1);assert.equal(m.unresolved,1);assert.equal(m.timed,0);assert.equal(m.meanOut,new TextEncoder().encode(JSON.stringify({jsonrpc:'2.0',id:2,result:{count:1}})).length);});
test('no matched response yields unavailable mean output and timing',()=>{const m=measure([req(1),req(1),{jsonrpc:'2.0',id:1,result:{}}]);assert.equal(m.matched,0);assert.equal(m.unresolved,2);assert.equal(m.meanOut,null);assert.equal(m.p50,null);});
