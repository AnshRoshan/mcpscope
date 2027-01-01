import type {Frame} from './analysis';

export type TimingEvidenceFrame=Pick<Frame,'method'|'status'|'durationMs'|'response'>;
export type RecordedOutcome='result'|'rpc-error'|'tool-error';

/** Match only retained, correlated tool-call response rows. Other frame
 * outcomes are not eligible timing evidence, regardless of a duration field. */
export function matchedToolTiming(frame:TimingEvidenceFrame):{outcome:RecordedOutcome;durationMs:number|null}|null{
 if(frame.method!=='tools/call'||frame.response===null||frame.response===undefined)return null;
 const outcome=frame.status==='ok'?'result':frame.status==='error'?'rpc-error':frame.status==='tool error'?'tool-error':null;
 if(!outcome)return null;
 const durationMs=typeof frame.durationMs==='number'&&Number.isFinite(frame.durationMs)&&frame.durationMs>=0?frame.durationMs:null;
 return {outcome,durationMs};
}
