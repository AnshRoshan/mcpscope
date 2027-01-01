import {matchedToolTiming,type TimingEvidenceFrame} from './matched-tool-timing';
export type {TimingEvidenceFrame} from './matched-tool-timing';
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
   const match=matchedToolTiming(f);
   if(!match)continue;
   if(match.outcome==='result')resultRows++;
   else if(match.outcome==='rpc-error')rpcErrors++;
   else toolErrors++;
   if(match.durationMs!==null)observed.push(match.durationMs);
 }
 const matched=resultRows+rpcErrors+toolErrors;
 observed.sort((a,b)=>a-b);
 const at=(p:number)=>observed.length?observed[Math.ceil(observed.length*p)-1]:null;
 const reported=Number.isSafeInteger(importedFrames)&&importedFrames>=frames.length&&importedFrames<=1000?importedFrames:null;
 return {retainedFrames:frames.length,importedFrames:reported,toolCalls:calls.length,matched,resultRows,rpcErrors,toolErrors,unresolved:calls.length-matched,timed:observed.length,missingTiming:matched-observed.length,p50:at(.5),p95:at(.95)};
}
