# Interpreting an MCPscope report

Use these reports to decide **what to inspect next**, not to approve access or certify safety. Configuration review describes a declared surface; capture analysis describes the retained recording. Neither observes a live system.

## Configuration review: priority and coverage

Review the JSON report in this order:

| Field | How to read it |
| --- | --- |
| `schemaVersion`, `rulesVersion` | Compare artifacts using matching versions. |
| `coverage.analyzed`, `coverage.notAnalyzed` | Read both. The scanner has not inspected server implementations, live permissions, actual runtime tools or model behavior. |
| `coverage.inferredServers` | Number of server declarations without a nonempty object tool catalog; the scanner inserts an inferred unknown capability, not evidence of a specific tool. |
| `coverage.httpAuthHints` (optional) | Number of HTTP(S) declarations, servers with nonempty explicit header maps, total header entries, servers with recognized explicit OAuth-related settings and servers requesting OIDC. Counts only. Headers may be non-auth settings; no actual authentication, credential resolution, authorization or effective client policy is verified. Absent means no supported HTTP declaration or older artifact, not credential absence. |
| `coverage.toolSelection` (optional) | Portable root `mcpServers` nonempty string filters: wildcard server count, named-filter server count and total named entries. All selection names omitted. Filters are not tool definitions or verified permissions. Empty arrays remain ambiguous and capabilities unknown. |
| `coverage.truncated` | At least one distinct finding was omitted by the cap (older previews conservatively flag reaching the cap). Results and drift are incomplete. False means no omitted distinct finding was detected, not that runtime coverage is complete. |
| `triples[].origin`, `scope` | Declared/inferred surface, not proven grants. Actions are inferred from names, and an omitted tool scope becomes `*`. |
| `credentialRefs[].name`, `lifetime` | Names of declared environment references; lifetime is unknown. No claim about valid or used credentials. |
| `findings[].ruleId`, `severity`, `fingerprint`, `steps` | Review the heuristic and implicated declaration IDs. A matched rule is a reason to investigate, not evidence an exploit happened. |
| `score`, `scoreMath` | Sum of finding severity weights (critical 25, high 15, medium 7, low 2), capped at 100. No statistical confidence or attack-probability percentage is calculated. |

Try this original, fictional configuration:

```json
{
  "mcpServers": {
    "demo": {
      "tools": [
        {"name": "read_email", "scope": "demo mailbox"},
        {"name": "send_message", "scope": "*"}
      ]
    },
    "opaque": {}
  }
}
```

In the current rules, it yields three findings: high `injection-write` (15), medium `broad-scope` (7), and low `unknown-tool` (2). Priority is **24/100**, with two server declarations, three triples, one inferred server, and no truncation. This supports reviewing the potential read-to-send path and unknown capabilities; it does not justify saying that the server is “76% secure.” Likewise, two scores of 100 need not have equally many findings, because the sum saturates.

Saved baseline reuse: choose a previously exported review JSON with **Load saved baseline** in Configuration review (1 MiB maximum). The local worker uses the same structural checks as the CLI, requires compatible review versions, and returns only versions, score, rule fingerprints and the truncation flag. The app retains that summary in tab memory, never a raw imported artifact or filename. Malformed or incompatible input does not replace the previous valid baseline. It is user-supplied evidence, not authenticated or proven to represent the same configuration. Clear baseline or reload to remove retained state.

For drift, `resolved` is a fingerprint absent from the new report, `new` is present only in the new report, and `persisted` is present in both. The CLI adds `coverageLimited` if either report was truncated. Review the affected declaration and verify any real control separately before treating a disappeared fingerprint as remediated.

## Capture reports: three different denominators

Import the following fictional JSONL under any sample name. The tool list declares an integer `count`; calls include a successful result, an RPC error, an invalid structured output, a missing response and an ambiguous repeated ID.

```jsonl
{"tools":[{"name":"read_email","inputSchema":{"type":"object"},"outputSchema":{"type":"object","properties":{"count":{"type":"integer"}},"required":["count"]}}]}
{"timestamp":"2027-01-01T00:00:00.000Z","message":{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_email"}}}
{"timestamp":"2027-01-01T00:00:00.040Z","message":{"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"count":2}}}}
{"timestamp":"2027-01-01T00:00:01.000Z","message":{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_email"}}}
{"timestamp":"2027-01-01T00:00:01.080Z","message":{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"Fictional error"}}}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_email"}}
{"jsonrpc":"2.0","id":3,"result":{"structuredContent":{"count":"two"}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"read_email"}}
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_email"}}
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_email"}}
{"jsonrpc":"2.0","id":5,"result":{"structuredContent":{"count":8}}}
```

In **Metrics**, expect:

| Export field | Value | Meaning |
| --- | ---: | --- |
| `calls` | 6 | Six retained tools/call requests, not six completed operations. |
| `matched` | 3 | Three attributable responses, including one RPC error. |
| `unresolved` | 3 | One pending request (ID 4) and two ambiguous requests (ID 5). The ambiguous response is not assigned to either. |
| `errors` | 1 | Matched RPC/tool errors, excluding unresolved calls and separate schema issues. |
| `timed` | 2 | Only two matched calls have usable, nonnegative timestamp pairs. |
| `p50`, `p95` | 40, 80 ms | Observed nearest-rank percentiles across those two timed calls, not reliable production latency estimates. |

Do not divide matched responses by calls and label it a success rate: errors are matched too. In Traffic, ID 3 still has status `ok` but is flagged for its output schema. The capture export contains one entry in `resultIssues` at `/result/structuredContent/count` and two protocol entries in `capture.anomalies` (duplicate pending ID and ambiguous response). Inspect the per-frame `status`, `durationMs`, request and response; timestamps can be missing, and `response: null` is not evidence of server failure.

### Read before sharing an export

- `capture.frameCount` is the original parsed frame count; `frames.length` counts the retained frames in this export. `partial: true` means fewer frames remain; metrics use retained frames, not the missing ones. Filtering the Traffic table is not an export filter. The separate surfaceCoverage marker records observed pagination; when pagination or unknown surface coverage is present, absent tool names are unconfirmed rather than proven removals or additions. The marker never certifies the completeness of a recording.
- `meanIn` averages byte lengths of retained request JSON across tool-call rows; `meanOut` averages matched retained response JSON only (null if none). Neither measures actual network bytes, token usage or cost. Masked tool labels cannot establish identity: per-tool metrics exclude masked call rows (see metricsCoverage.maskedCallsExcluded), but the underlying frames are still retained in Traffic; schema attribution and surface comparison explicitly mark masked names as indeterminate.
- `inspection.violations` concerns retained tool definitions, and `inspection.findings` concerns static name/description indicators. `resultIssues` concerns recorded structured output; missing or invalid schemas and duplicate definitions can make validation unavailable or inconclusive. Checks see masked data.
- Review the entire download, including fields outside the current table/filter. Automatic masking is incomplete, and these reports do not establish actual authorization.

A useful review note records the rule/schema observation, the exact capture scope and denominator, what is unobserved, and which evidence or test the reviewer still needs. Avoid claiming a confidence level, verified permission boundary or production incident based only on these reports.

Implementation references: [static scanner and score](../tools/engine.mjs), [capture parsing and schema checks](../src/lib/analysis.ts), [metric calculations](../src/lib/metrics.ts), [worker output](../review-worker.mjs), and [browser export](../src/app/page.tsx). See also the [README limits and trust boundary](../README.md#limits-and-trust-boundary).

## Triage retained configuration findings

**Availability:** the finding triage controls require current source or a later package containing them; preview.6 has the earlier findings list.

The browser Rule findings view initially orders retained findings by severity (highest first, stable within equal severities). Filter by severity or rule type, or search only the displayed, already-masked report fields: titles, rule IDs, displayed resource paths, remediations and fingerprints. Stored report order remains available.

- Each page contains up to 25 findings. Visible/matching/retained counts distinguish pagination from filtering. Reset findings view restores the full retained set, first page and severity order. A new static review resets its triage view.
- Option counts reflect all retained findings rather than the active filters. A zero-match filter is not a clean scan, and a truncated report always warns that findings were omitted before filtering.
- Filtering/order/page never alters the score, rule evidence, pinned baseline fingerprints or full JSON export. The CLI and HTML report continue to operate on the original reviewed artifact, not the current UI subset. Search and UI state stay in tab memory and are not exported.
