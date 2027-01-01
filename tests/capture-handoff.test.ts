import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,inspectTools,inspectResults} from '../src/lib/analysis';
import {renderCaptureHandoff,captureHandoffFilename} from '../src/lib/capture-handoff';
const marker='UNREDACTED_SYNTHETIC_CONFIDENTIAL_MARKER';
const markup='<img src="https://fixture.invalid/'+marker+'" onerror="globalThis.BAD=true">';
function fixture(){
 const parsed=parseCapture(JSON.stringify([
  {tools:[{name:marker,description:markup,inputSchema:{type:'object'},outputSchema:{type:'object',required:[marker]}}],nextCursor:marker},
  {timestamp:'2027-01-01T00:01:00.000Z',message:{jsonrpc:'2.0',id:marker,method:'tools/call',params:{name:marker,arguments:{private:markup}}}},
  {timestamp:'2027-01-01T00:01:00.125Z',message:{jsonrpc:'2.0',id:marker,result:{structuredContent:{private:marker}}}},
  {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',id:2,error:{code:-1,message:marker}},
  {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',id:3,result:{isError:true,content:[{type:'text',text:marker}]}},
  {jsonrpc:'2.0',id:4,method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',id:5,method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',id:5,method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',id:{marker},method:'tools/call',params:{name:marker}},
  {jsonrpc:'2.0',method:'notifications/'+marker,params:{name:marker}}
 ]));
 return {...parsed,frameCount:parsed.frames.length,name:marker,createdAt:marker,inspection:inspectTools(parsed.tools),resultIssues:inspectResults(parsed.frames,parsed.tools),provenance:{server:marker}};
}
test('real parsed capture projects exact separate request, notification, matched, timed and note counts',()=>{
 const capture=fixture();const html=renderCaptureHandoff(capture,capture.frames);
 assert.equal(capture.frames.length,8);
 assert.match(html,/<dd>7<\/dd>/);assert.match(html,/Matched request rows<\/dt><dd>3<\/dd>/);
 assert.match(html,/Timed matched rows<\/dt><dd>1<\/dd>/);
 assert.match(html,/Matched RPC error<\/dt><dd>1<\/dd>/);assert.match(html,/Matched tool error<\/dt><dd>1<\/dd>/);
 assert.match(html,/Ambiguous correlation<\/dt><dd>2<\/dd>/);assert.match(html,/Invalid request ID<\/dt><dd>1<\/dd>/);
 assert.match(html,/Notification rows \(not requests\)<\/dt><dd>1<\/dd>/);
 assert.match(html,/Tool-call request rows \(subset\)<\/dt><dd>7<\/dd>/);
 assert.match(html,/Pagination observed/);assert.match(html,/Protocol success is not evidence/);
 assert.match(html,/Output review notes \(may include skips\)<\/dt><dd>1<\/dd>/);
 assert.doesNotMatch(html,/<(?:img|script|iframe|link)\b/i);assert.ok(!html.includes(marker)&&!html.includes('2027-01-01')&&!html.includes('fixture.invalid')&& !html.includes('987654321'));
 assert.equal(captureHandoffFilename,'mcpscope-capture-handoff.html');
});
test('capture order and arbitrary unretained strings do not alter the handoff',()=>{
 const c=fixture(),before=renderCaptureHandoff(c,c.frames);
 const altered={...c,name:'different',provenance:{server:markup},anomalies:c.anomalies.map(()=>markup),inspection:{violations:c.inspection.violations.map(()=>markup),findings:c.inspection.findings.map(()=>markup)},resultIssues:c.resultIssues.map(()=>markup),tools:[markup]};
 const rows=[...c.frames].reverse().map(f=>({...f,rpcId:markup,toolName:markup,timestamp:markup,request:markup,response:f.response===null?null:markup,durationMs:f.durationMs===null?null:987654321}));
 assert.equal(renderCaptureHandoff(altered,rows),before);
});
test('partial and empty scopes preserve unavailable evidence, no invented rates',()=>{
 const c=fixture(),html=renderCaptureHandoff(c,[c.frames[0]]);
 assert.match(html,/Partial retained rows<\/strong> .*1 of 8/);assert.match(html,/Collect or restore omitted frame rows/);
 assert.match(html,/Request rows<\/dt><dd>1<\/dd>/);
 assert.match(html,/Output review notes \(may include skips\)<\/dt><dd>1<\/dd>/);
 const empty={frameCount:0,tools:[],anomalies:[],inspection:{violations:[],findings:[]},resultIssues:[],surfaceObserved:false,surfaceCoverage:'unknown'} as const;
 const output=renderCaptureHandoff(empty,[]);
 assert.match(output,/No catalog was observed/);assert.match(output,/0 of 0/);assert.match(output,/Matched request rows<\/dt><dd>0<\/dd>/);
 assert.doesNotMatch(output.split('<body>')[1],/NaN|Infinity|100%|0%/);
});
test('malformed or inconsistent inputs fail generically, without reflecting content',()=>{
 const c=fixture(),row=c.frames[0],reject=(source:any,frames:any)=>assert.throws(()=>renderCaptureHandoff(source,frames),{message:'Capture evidence is inconsistent or outside supported bounds.'});
 reject({...c,frameCount:-1},c.frames);reject({...c,frameCount:1001},c.frames);reject({...c,frameCount:0},c.frames);
 reject(c,[row,row]);reject(c,[{...row,ordinal:9}]);reject(c,[{...row,status:marker}]);reject(c,[{...row,response:null}]);reject(c,[{...row,durationMs:Infinity}]);
 reject({...c,surfaceCoverage:marker},c.frames);reject({...c,surfaceObserved:false},c.frames);reject({...c,resultIssues:marker},c.frames);
});
test('schema skips remain review notes, not confirmed invalid output or unique failed calls',()=>{
 const c=fixture(),notes=[...c.resultIssues,{reason:'catalog-unobserved',ordinal:0,message:marker},{reason:'catalog-ambiguous',ordinal:0,message:marker},{reason:'catalog-changed',ordinal:0,message:marker}];
 const html=renderCaptureHandoff({...c,resultIssues:notes},c.frames);
 assert.match(html,/Output review notes \(may include skips\)<\/dt><dd>4<\/dd>/);
 assert.match(html,/multiple notes can refer to a single definition or call/);
 assert.match(html,/Matched protocol success<\/dt><dd>1<\/dd>/);
 for(const reason of ['catalog-unobserved','catalog-ambiguous','catalog-changed',marker])assert.ok(!html.includes(reason));
});
