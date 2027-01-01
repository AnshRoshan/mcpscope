import type {Frame} from './analysis';

export type TimingEvidenceFrame=Pick<Frame,'method'|'status'|'durationMs'|'response'>;
export type CaptureTimingSummary={
  retainedFrames:number;
  importedFrames:number|null;
  toolCalls:number;
  matched:number;
  resultRows:number;
  rpcErrors:number;
  toolErrors:number;
  unresolved:number;
  timed:number;
  missingTiming:number;
  p50:number|null;
  p95:number|null;
};

/** Aggregate only recorded tool-call requests, including masked and unnamed targets.
 * A retained result is a protocol outcome, never a quality judgment.
 * Timing coverage is conditional on a matched response, not a time-window rate.
 */
export function summarizeCaptureTiming(frames:readonly TimingEvidenceFrame[],importedFrames:number):CaptureTimingSummary{
 const calls=frames.filter(f=>f.method==='tools/call'&&f.status!=='notification');
 let resultRows=0,rpcErrors=0,toolErrors=0;
 const observed:number[]=[];
 for(const f of calls){
   if(f.response===null||f.response===undefined)continue;
   if(f.status==='ok')resultRows++;
   else if(f.status==='error')rpcErrors++;
   else if(f.status==='tool error')toolErrors++;
   else continue;
   if(typeof f.durationMs==='number'&&Number.isFinite(f.durationMs)&&f.durationMs>=0)observed.push(f.durationMs);
 }
 const matched=resultRows+rpcErrors+toolErrors;
 observed.sort((a,b)=>a-b);
 const at=(p:number)=>observed.length?observed[Math.ceil(observed.length*p)-1]:null;
 const reported=Number.isSafeInteger(importedFrames)&&importedFrames>=frames.length&&importedFrames<=1000?importedFrames:null;
 return {retainedFrames:frames.length,importedFrames:reported,toolCalls:calls.length,matched,resultRows,rpcErrors,toolErrors,unresolved:calls.length-matched,timed:observed.length,missingTiming:matched-observed.length,p50:at(.5),p95:at(.95)};
}
