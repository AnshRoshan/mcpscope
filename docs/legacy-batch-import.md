# Inspect an archived JSON-RPC batch

**Availability:** current source or a later portable package explicitly including this workflow. Not in the v0.1.0-preview.6 ZIP.

Some historical recordings group multiple JSON-RPC messages into a single recorded array. [MCP revision 2025-03-26](https://modelcontextprotocol.io/specification/2025-03-26/basic/index) supported these batches; the [2025-06-18 changelog](https://modelcontextprotocol.io/specification/2025-06-18/changelog) removed support. MCPscope can inspect suitable historical recordings offline. This is not an assertion that current MCP implementations support batching, or that the recorded version was negotiated.

## Try the fictional file

1. Save [legacy-batch.jsonl](examples/legacy-batch.jsonl) and open the local workbench. The file is a handwritten fictional example; it was not produced by any running server and contains no credentials, commands, or endpoints.
2. Select **Import capture**, keep **Generic JSON / JSONL**, choose the file, give it a fictional label and import it. Each line wraps one request or response batch under a message or payload field. The same records may also be represented as a JSON array of those wrappers.
3. Inspect **Traffic** and **Tools**. Expect four matched frames and one observed tool definition, read_note:

| Recorded request | Matched protocol status | Observed duration |
| --- | --- | ---: |
| tools/list, numeric ID 1 | ok | 20 ms |
| ping, numeric ID 2 | ok | 20 ms |
| tools/call, numeric ID 7 | ok | 40 ms |
| tools/call, string ID "7" | ok | 40 ms |

The responses appear in a different array order from the requests. The numeric and string IDs are different evidence identities. Durations are calculated from the **batch observation timestamps**, not individual execution times or internal latency. Neither array order nor matched response establishes server identity, session continuity or execution order.

In **Recorded call evidence**, the first tool call has valid retained input arguments; the second has a type mismatch. Both have an ok protocol outcome. The second also produces an output schema note for /result/structuredContent/count. An absent output note is not proof of conformance. **Metrics** shows two matched read_note calls with p50 and p95 of 40 ms.

For a headless count-only review in a source build or later portable package that supports historical batches, run `node tools/capture-review.mjs docs/examples/legacy-batch.jsonl` (use the separately saved example path in a portable folder). Expect 4 frames, 4 observed durations, one definition and one output review note. These are observation counts, not a negotiated MCP version or compatibility proof.

## Scope of this review

The generic importer recognizes recorded homogeneous request/notification arrays or homogeneous response arrays in nested JSON/JSONL records. Ambiguous/mixed or nested batch envelopes are rejected, not interpreted as tool catalogs. A direct named-tool array or an explicit tools catalog is separate evidence. An empty raw catalog remains a supported standalone input; an empty array inside a recording is ambiguous. Expanded records share the existing 1 MiB and 1,000-message limits.

Duplicate response IDs within a batch remain uncorrelated. A change notification in a request batch cannot establish ordering relative to its siblings; simultaneous catalog observations cannot establish which definition applied to an outstanding call. Multiple catalog observations in a response batch are retained as historical surface evidence, not current ordered schemas. Generic captures still have no verified direction or session identity. The explicit MCPorter recorder import continues to require its own per-envelope metadata and does not infer batch scopes.

See the [JSON-RPC 2.0 batch specification](https://www.jsonrpc.org/specification#batch) for historic message shape and the [report interpretation guide](report-interpretation.md) for evidence limits. Import only a fictional or separately sanitized, authorized recording. No MCP command or endpoint is invoked and no traffic is replayed.
