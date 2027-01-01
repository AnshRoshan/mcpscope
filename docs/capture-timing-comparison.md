# Compare recorded tool-call evidence

**Availability:** current source or a later portable package explicitly including this workflow. Not in the v0.1.0-preview.6 ZIP.

Open **Metrics** and choose two different imported captures in **Compare recorded tool-call evidence**. They are selected by retained capture identity, not matched by tool name, server alias, timestamp or RPC id. Two scopes from the same MCPorter file are still independent observations.

- **Frame rows retained / imported** describes workspace retention of the imported scope, not source completeness. The recorded request counts exclude one-way notifications and non-`tools/call` methods. Unlike the existing per-tool metrics, these aggregate counts include masked and unnamed tool targets because no tool identity attribution is needed; per-tool totals can legitimately be smaller.
- A result received, RPC error or tool-reported error counts as a matched response only when a corresponding retained response exists. Unresolved or invalid correlations are not assigned a response status. A result received does not certify correctness.
- Observed durations use only matched calls with finite non-negative latency; measured zero remains zero and absent or invalid times are unavailable. The `p50` and `p95` values are nearest-rank estimates on each capture's timed sample, including error responses. Always look at the timed count; small or different samples are not comparable benchmarks.
- A surface-only capture has no calls or measured latency. Current bounded imports admit the full returned frame set or reject the import; partial retention is represented conservatively if fewer rows are present than the imported count. Even all retained rows are not proof that the input recorded every source event. Deleting a selected capture clears that selection instead of silently picking another. Switching the active per-tool view does not change the selected comparison.

The panel shows aggregate counts and observed duration summaries, not source payloads, tool identity joins, session linkage, rates, acceptance/quality scores, causal effects or a claim that one capture is faster. Neither filtering nor selecting the captures contacts or replays any configured endpoint. This is a local workspace view; it does not alter the full-capture export or the count-only handoff.

## Inspect distribution shape

After choosing two captures, expand **Observed duration distribution**. Fixed, non-overlapping millisecond bands expose counts hidden by two percentile summaries. Zero has its own band. The remaining bands use their stated inclusive lower and exclusive upper boundaries (except the open-ended final band). The optional **Recorded outcome** selector separates result received, RPC errors and tool-reported errors, not result correctness or cause.

Both columns share one bar count scale and display exact counts in an accessible table. The scale is the largest band count among the currently selected outcomes in either capture. No percentages or normalized rates are computed. Matched responses without valid observed durations appear as a separate unavailable count, never in a zero-duration band. All unresolved correlations are excluded; retention and matched/timed counts are explicit. An outcome with no observed samples is not a claim of zero latency.

These distributions are descriptive retained observations only. Different capture lengths, traffic mix, missing timing and uncertain continuity make performance improvement or causation unestablished. Changing a capture resets the distribution view; neither opening it nor selecting an outcome alters capture exports, contacts an endpoint, or replays a recorded call.
