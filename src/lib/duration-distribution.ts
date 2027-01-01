import {matchedToolTiming,type RecordedOutcome,type TimingEvidenceFrame} from './matched-tool-timing';

export type DurationOutcome='all'|RecordedOutcome;
export const durationBands=[
 '0 ms','Greater than 0 and below 10 ms','10 to below 50 ms','50 to below 100 ms',
 '100 to below 250 ms','250 to below 1,000 ms','1,000 to below 5,000 ms','5,000 ms and above'
] as const;
export type DurationBandCounts={matched:number;timed:number;unavailable:number;bands:number[]};
export type DurationDistribution=Record<DurationOutcome,DurationBandCounts>;

const empty=():DurationBandCounts=>({matched:0,timed:0,unavailable:0,bands:durationBands.map(()=>0)});
const band=(ms:number)=>ms===0?0:ms<10?1:ms<50?2:ms<100?3:ms<250?4:ms<1000?5:ms<5000?6:7;
function count(target:DurationBandCounts,ms:number|null){
 target.matched++;
 if(ms===null){target.unavailable++;return;}
 target.timed++;target.bands[band(ms)]++;
}

/** Count fixed, mutually exclusive bands. Never return actual durations or
 * payloads, identities, timestamps, percentages, or inferred rates. */
export function summarizeDurationDistribution(frames:readonly TimingEvidenceFrame[]):DurationDistribution{
 const result:DurationDistribution={all:empty(),result:empty(),'rpc-error':empty(),'tool-error':empty()};
 for(const f of frames){
  const observed=matchedToolTiming(f);
  if(!observed)continue;
  count(result.all,observed.durationMs);
  count(result[observed.outcome],observed.durationMs);
 }
 return result;
}
