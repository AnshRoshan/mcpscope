import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderTimingComparisonHandoff,timingHandoffFilename} from '../src/lib/timing-comparison-handoff';
import {durationBands} from '../src/lib/duration-distribution';

const row=(status:string,durationMs:number|null,response:unknown={},method='tools/call')=>({method,status,durationMs,response,toolName:'SECRET_TOOL',request:{id:'SECRET_RPC_ID',params:'SECRET_ARGUMENT'},timestamp:'SECRET_TIMESTAMP'});
const source=(frames:ReturnType<typeof row>[],importedFrameCount:number)=>({frames,importedFrameCount,id:'SECRET_CAPTURE_ID',name:'SECRET_CAPTURE_NAME',server:'SECRET_SERVER',privateMetadata:'SECRET_METADATA'});

test('comparison JSON has only fixed labels and numeric evidence; no retained identity, payload or absolute time',()=>{
 const a=source([row('ok',0,{text:'SECRET_RESPONSE'}),row('error',80),row('pending',null,null),row('notification',null,null),row('ok',99,{},'tools/list')],8);
 const b=source([row('tool error',20),row('ok',null),row('invalid',null,null)],3);
 const rendered=renderTimingComparisonHandoff(a,b),r=JSON.parse(rendered);
 assert.equal(timingHandoffFilename,'mcpscope-timing-comparison.json');
 assert.equal(r.format,'mcpscope-timing-comparison-v1');
 assert.match(r.selection,/Before is selected capture A; After is selected capture B.*do not establish chronology/);
 assert.equal(r.durationUnit,'ms');assert.deepEqual(r.durationBands,durationBands);
 assert.doesNotMatch(rendered,/SECRET_|requestPayload|responsePayload|absoluteTimestamp/);
 assert.deepEqual(Object.keys(r.before),['retainedFrameRows','importedFrameRows','retentionCoverage','recordedToolCallRequests','matchedResponses','resultReceived','rpcError','toolReportedError','unresolvedOrInvalidCorrelation','matchedCallsWithTiming','matchedCallsWithoutTiming','observedP50Ms','observedP95Ms','durationDistribution']);
 assert.deepEqual(Object.values(r.before).slice(0,13),[5,8,'partial-retained',3,2,1,1,0,1,2,0,0,80]);
 assert.deepEqual(Object.values(r.after).slice(0,13),[3,3,'all-imported-rows-retained',3,2,1,0,1,1,1,1,20,20]);
 assert.deepEqual(r.before.durationDistribution.allMatched,{matchedResponses:2,timedSamples:2,unavailableDuration:0,countsByBand:[1,0,0,1,0,0,0,0]});
 assert.deepEqual(r.after.durationDistribution.allMatched,{matchedResponses:2,timedSamples:1,unavailableDuration:1,countsByBand:[0,0,1,0,0,0,0,0]});
 assert.deepEqual(r.after.durationDistribution.resultReceived,{matchedResponses:1,timedSamples:0,unavailableDuration:1,countsByBand:[0,0,0,0,0,0,0,0]});
 assert.deepEqual(r.after.durationDistribution.toolReportedError,{matchedResponses:1,timedSamples:1,unavailableDuration:0,countsByBand:[0,0,1,0,0,0,0,0]});
 assert.ok(r.limits.some((s:string)=>s.includes('confidential')&&s.includes('individual recorded duration')));
 assert.deepEqual(renderTimingComparisonHandoff(source([...a.frames].reverse(),8),source([...b.frames].reverse(),3)),rendered);
 const swapped=JSON.parse(renderTimingComparisonHandoff(b,a));assert.deepEqual(swapped.before,r.after);assert.deepEqual(swapped.after,r.before);
});

test('unknown import coverage, empty and entirely missing timing remain distinguishable from measured zero',()=>{
 const r=JSON.parse(renderTimingComparisonHandoff(source([],NaN),source([row('ok',null),row('error',-1),row('tool error',Infinity),row('pending',0,null)],4)));
 assert.equal(r.before.retentionCoverage,'unknown-imported-count');assert.equal(r.before.importedFrameRows,null);
 assert.equal(r.before.observedP50Ms,null);assert.equal(r.before.observedP95Ms,null);assert.equal(r.before.matchedResponses,0);
 assert.equal(r.after.observedP50Ms,null);assert.equal(r.after.observedP95Ms,null);
 assert.equal(r.after.matchedResponses,3);assert.equal(r.after.unresolvedOrInvalidCorrelation,1);
 assert.deepEqual(r.after.durationDistribution.allMatched,{matchedResponses:3,timedSamples:0,unavailableDuration:3,countsByBand:[0,0,0,0,0,0,0,0]});
});
