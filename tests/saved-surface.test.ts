import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectSavedSurface} from '../src/lib/saved-surface';
import {parseCapture,inspectTools,inspectResults} from '../src/lib/analysis';
import {summarizeToolMetrics} from '../src/lib/metrics';
import {compareSurfaces} from '../src/lib/surface';
const date='2026-05-16T12:00:00.000Z';
const frameRows=[{jsonrpc:'2.0',id:1,method:'tools/list'},{jsonrpc:'2.0',id:1,result:{tools:[{name:'fixture',description:'reviewed fixture',inputSchema:{type:'object'},outputSchema:false,annotations:{readOnlyHint:true},unknownToolField:'OMIT_TOOL_EXTENSION'}]}},{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'fixture',arguments:{privateContent:'OMIT_RETAINED_FRAME_DATA'}}},{jsonrpc:'2.0',id:2,result:{structuredContent:{}}}];
function exportFixture(){
 const cap=parseCapture(JSON.stringify(frameRows));
 return JSON.parse(JSON.stringify({format:'mcpscope/capture-1',redaction:'automatic pattern matching; review before distribution',partial:false,frameCoverage:'all-retained',inspection:inspectTools(cap.tools),resultIssues:inspectResults(cap.frames,cap.tools),metrics:summarizeToolMetrics(cap.frames),metricsCoverage:{maskedCallsExcluded:0},capture:{name:'Fixture',createdAt:date,frameCount:cap.frames.length,tools:cap.tools,anomalies:cap.anomalies,surfaceObserved:cap.surfaceObserved,surfaceCoverage:cap.surfaceCoverage},frames:cap.frames}));
}
const clone=(x:unknown)=>JSON.parse(JSON.stringify(x));
const rejected=(value:unknown)=>assert.throws(()=>projectSavedSurface(value),/^Error: Invalid saved capture surface artifact\.$/);
test('actual capture export shape projects only supplied comparator fields and coverage',()=>{
 const art=exportFixture();art.capture.anomalies=['OMIT_ANOMALIES'];art.inspection.extra='OMIT_INSPECTION';art.metrics=[{private:'OMIT_METRICS'}];art.resultIssues=[{private:'OMIT_RESULT_ISSUES'}];
 const out=projectSavedSurface(art);
 assert.deepEqual(out,{kind:'saved-capture-surface',origin:'supplied-artifact',name:'Fixture',createdAt:date,surface:[{name:'fixture',description:'reviewed fixture',inputSchema:{type:'object'},outputSchema:false,annotations:{readOnlyHint:true}}],surfaceObserved:true,surfaceCoverage:'observed',frameCoverage:'all-retained',frameCount:2,retainedFrameCount:2});
 assert.ok(!JSON.stringify(out).includes('OMIT_'));assert.deepEqual(compareSurfaces(out.surface,[{...out.surface[0]}]),[]);
});
test('partial frame retention and paginated or unknown coverage remain explicit with supplied scope metadata',()=>{
 const provenance={format:'mcporter',server:'server-17',initiator:'recv',sessionContinuity:'unknown',lifecycleCount:9};
 for(const coverage of ['pagination-observed','unknown']){
  const art=exportFixture();art.capture.provenance={...provenance,extra:'OMIT_RAW_PROVENANCE'};art.capture.surfaceCoverage=coverage;art.frames=art.frames.slice(1);art.partial=true;art.frameCoverage='partial-retained';
  const out=projectSavedSurface(art);assert.equal(out.surfaceCoverage,coverage);assert.equal(out.frameCoverage,'partial-retained');assert.equal(out.frameCount,2);assert.equal(out.retainedFrameCount,1);assert.deepEqual(out.provenance,provenance);assert.equal(out.origin,'supplied-artifact');assert.ok(!JSON.stringify(out).includes('OMIT_RAW_PROVENANCE'));
 }
});
test('explicit observed empty catalog can be projected but absent, inferred, or contradictory markers cannot',()=>{
 const art=exportFixture();art.capture.tools=[];art.capture.frameCount=0;art.frames=[];art.capture.surfaceCoverage='pagination-observed';
 assert.deepEqual(projectSavedSurface(art).surface,[]);assert.equal(projectSavedSurface(art).surfaceObserved,true);assert.equal(projectSavedSurface(art).surfaceCoverage,'pagination-observed');
 for(const marker of [false,undefined,'true']){const bad=clone(art);bad.capture.surfaceObserved=marker;if(marker===undefined)delete bad.capture.surfaceObserved;rejected(bad);}
 const bad=clone(art);delete bad.capture.surfaceCoverage;rejected(bad);
});
test('artifact cannot manufacture versions, retention totals, ordinal identities, or observed metadata',()=>{
 const mutations=[(a:any)=>a.format='mcpscope/capture-2',(a:any)=>delete a.format,(a:any)=>delete a.capture,(a:any)=>delete a.partial,(a:any)=>delete a.frameCoverage,(a:any)=>a.capture.frameCount=1,(a:any)=>a.capture.frameCount=1001,(a:any)=>a.capture.frameCount=3,(a:any)=>a.partial=true,(a:any)=>a.frameCoverage='partial-retained',(a:any)=>a.frames[1].ordinal=0,(a:any)=>a.frames[1].ordinal=2,(a:any)=>a.frames[1].durationMs=-1,(a:any)=>a.frames[1].status='invented',(a:any)=>a.frames[1].response=null,(a:any)=>a.capture.createdAt='2026-02-31T12:00:00.000Z',(a:any)=>a.capture.name=' ',(a:any)=>a.capture.surfaceCoverage='complete',(a:any)=>a.capture.tools=[null],(a:any)=>a.capture.tools=[{name:42}]];
 for(const mutate of mutations){const art=exportFixture();mutate(art);rejected(art);}
 const art=exportFixture();art.frames=[{ordinal:0},{ordinal:1}];rejected(art);
});
test('invalid supplied scope metadata fails without raw echoes and valid unknown continuity is not upgraded',()=>{
 const valid={format:'mcporter',server:'server-1',initiator:'send',sessionContinuity:'unknown',lifecycleCount:0};
 for(const change of [{format:'raw'},{server:'PRIVATE_RAW_SERVER'},{server:'server-0'},{server:'server-1001'},{initiator:'server'},{sessionContinuity:'confirmed'},{lifecycleCount:-1},{lifecycleCount:1001},{lifecycleCount:0.5}]){
  const art=exportFixture();art.capture.provenance={...valid,...change};rejected(art);
 }
 const art=exportFixture();art.capture.provenance=valid;const out=projectSavedSurface(art);assert.equal(out.provenance?.sessionContinuity,'unknown');assert.equal(out.origin,'supplied-artifact');
});
test('projection re-masks known credential patterns without deduping masked identities or retaining raw frame payloads',()=>{
 const art=exportFixture();art.capture.name='Bearer SYNTHETIC_CAPTURE_NAME_123';const one='sk-SYNTHETIC_TOOL_A_1234',two='sk-SYNTHETIC_TOOL_B_1234';art.capture.tools=[{name:one,inputSchema:{type:'object',properties:{token:{type:'string'}}}},{name:two,inputSchema:{type:'object'}}];
 const out=projectSavedSurface(art);assert.equal(out.name,'[REDACTED]');assert.deepEqual(out.surface.map(t=>t.name),['[REDACTED]','[REDACTED]']);assert.equal(out.surface.length,2);assert.ok(!JSON.stringify(out).includes('SYNTHETIC_'));assert.ok(!JSON.stringify(out).includes('OMIT_RETAINED_FRAME_DATA'));
 const changes=compareSurfaces(out.surface,[]);assert.ok(changes.some(c=>c.kind==='ambiguous'&&!c.breaking));assert.ok(!changes.some(c=>c.kind==='removed'));
});
test('bounds cover ignored fields as well as retained surface: counts, children, depth, nodes and bytes',()=>{
 const mutations=[(a:any)=>a.capture.tools=Array(1001).fill({name:'fixture'}),(a:any)=>a.frames=Array(1001).fill({ordinal:0}),(a:any)=>a.extra=Array(2001).fill(0),(a:any)=>a.extra=Array.from({length:60},()=>Array(1000).fill(0)),(a:any)=>{let deep:unknown={};for(let i=0;i<35;i++)deep={deep};a.extra=deep;},(a:any)=>a.extra='PRIVATE_LARGE_FIELD_'+ 'x'.repeat(1_048_576),(a:any)=>a.extra=Infinity];
 for(const mutate of mutations){const art=exportFixture();mutate(art);rejected(art);}
});

test('saved capture names are bounded after re-masking and never retain short raw credential-like URI labels',()=>{
 const art=exportFixture();art.capture.name='x://a@b '.repeat(20);assert.equal(art.capture.name.length,160);
 const out=projectSavedSurface(art);assert.equal(out.name.length,160);assert.ok(!JSON.stringify(out).includes('x://a@b'));
 art.capture.name+=' ';rejected(art);
});
