import {summarizeCaptureTiming,type TimingEvidenceFrame} from './capture-timing-comparison';
import {durationBands,summarizeDurationDistribution,type DurationBandCounts} from './duration-distribution';

type TimingHandoffSource={frames:readonly TimingEvidenceFrame[];importedFrameCount:number};
export const timingHandoffFilename='mcpscope-timing-comparison.json';

const distribution=(row:DurationBandCounts)=>({
 matchedResponses:row.matched,
 timedSamples:row.timed,
 unavailableDuration:row.unavailable,
 countsByBand:[...row.bands],
});

function evidence(source:TimingHandoffSource){
 const summary=summarizeCaptureTiming(source.frames,source.importedFrameCount);
 const bands=summarizeDurationDistribution(source.frames);
 // Explicitly project fixed numeric fields. Capture labels, metadata, frames
 // and other source fields never enter the serialized artifact.
 return {
  retainedFrameRows:summary.retainedFrames,
  importedFrameRows:summary.importedFrames,
  retentionCoverage:summary.importedFrames===null?'unknown-imported-count':summary.retainedFrames===summary.importedFrames?'all-imported-rows-retained':'partial-retained',
  recordedToolCallRequests:summary.toolCalls,
  matchedResponses:summary.matched,
  resultReceived:summary.resultRows,
  rpcError:summary.rpcErrors,
  toolReportedError:summary.toolErrors,
  unresolvedOrInvalidCorrelation:summary.unresolved,
  matchedCallsWithTiming:summary.timed,
  matchedCallsWithoutTiming:summary.missingTiming,
  observedP50Ms:summary.p50,
  observedP95Ms:summary.p95,
  durationDistribution:{
   allMatched:distribution(bands.all),
   resultReceived:distribution(bands.result),
   rpcError:distribution(bands['rpc-error']),
   toolReportedError:distribution(bands['tool-error']),
  },
 };
}

/** A deterministic aggregate comparison of two already selected, retained
 * scopes. Deliberately not an importable capture or evidence of chronology. */
export function renderTimingComparisonHandoff(before:TimingHandoffSource,after:TimingHandoffSource):string{
 return JSON.stringify({
  format:'mcpscope-timing-comparison-v1',
  selection:'Before is selected capture A; After is selected capture B. These labels do not establish chronology.',
  scope:'Independent retained capture scopes; frame coverage is not full recording or production coverage. Tool-call requests only; notifications excluded.',
  durationUnit:'ms',
  percentileMethod:'Nearest rank over timed matched responses, including matched errors. Null means unavailable, not zero.',
  durationBands:[...durationBands],
  limits:[
   'Each distribution count maps by index to a fixed duration band. Unavailable durations are not in any band.',
   'Tool-call outcomes are recorded protocol evidence, not verified result correctness or authorization.',
   'No identity, session continuity, shared workload, actual concurrency, time-window rate, causal or performance improvement claim is established.',
   'Aggregate operational counts and timing statistics may still be confidential. In small samples, percentiles can disclose an individual recorded duration. Review before sharing.',
  ],
  before:evidence(before),
  after:evidence(after),
 },null,2)+'\n';
}
