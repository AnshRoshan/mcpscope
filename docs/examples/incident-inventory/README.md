# Investigate a fictional inventory incident (12–15 minutes)

A made-up warehouse assistant reported that an inventory update completed, but its recorded result has the wrong type. Later, inventory tool definitions changed while another call was outstanding. You need to decide what is actually established, what must be investigated, and what cannot be claimed from the recording.

**Everything is fictional.** There are no real credentials, warehouse records, executable commands, endpoints or actual stock changes. The redaction marker in the recording is a deliberately harmless test value. Do not paste these files into an actual MCP client.

## Prepare

Use a checkout or local package that has **Filters and order** in Traffic and **Recorded call evidence** in Tools (older released previews may not have these features). Follow the [local quickstart](../../quickstart.md) to start MCPscope on loopback. Save the configuration file (GitHub Raw view if downloading). Current source builds also bundle the recording as a fictional import draft, so downloading the second file is optional; if the new sample button is absent, use the recording file below:

- [configuration.json](configuration.json) — declared inventory tools for the static review.
- [recorded-incident.ndjson](recorded-incident.ndjson) — 20 fictional timestamped JSON-RPC messages, representing 11 retained request/notification frames.

Keep the same app tab open throughout the investigation. These are generic timestamped JSONL envelopes, not MCPorter records; use the default import format. For recorder-specific scopes and direction, see [MCPorter import](../../mcporter-import.md).

## 1. Review the static configuration (2 minutes)

In **Config review**, choose the configuration file and select **Run static review**. Under Review results, you should see:

- **22/100** review priority, **2 rule hits**, **2 declarations**.
- **injection-write** (high, 15 points): a file-reading capability and a write capability coexist.
- **broad-scope** (medium, 7 points): the update tool declares wildcard scope.

This is a heuristic preflight, not a 22% probability of compromise or evidence that anyone has executed these tools.

Select **Preview redacted report**. Inspect the exact report and optionally **Download reviewed JSON**. The configuration declares no remote endpoint, command or credential reference. Keep the static review open for the later cross-check.

## 2. Find the suspect call in the recording (3 minutes)

Select **Import capture**, keep **Generic JSON / JSONL**, then choose **Load fictional inventory tutorial** if available. This fills the import draft and name with the same recording, but does not run a review or modify existing captures. Inspect the draft and select **Import capture**. On older packages without this sample button (including preview.5 and preview.6), enter the name **Fictional inventory incident**, choose the recording file above, and select **Import capture**. The Traffic table begins in recorded order and should display frames **001–011**.

1. In **Filter traffic**, enter `method:tools/call`. Open **Filters and order**, set **Timing evidence → At least a duration**, enter **30** milliseconds, then set **Row order → Slowest first**. The three rows are **003 (160 ms), 004 (50 ms), 006 (30 ms)**. The threshold includes 30.
2. Open frame **003**. Its status is `ok` (a result was recorded), with a **schema note** badge. Summary shows an output review note at `/result/structuredContent/changed`: **must be boolean**. In Request, quantity is the string `"2"`, not the integer `2`; in Response, changed is the string `"yes"`. These are recorded mismatches, not evidence that stock actually changed.
3. Close the details and select **Reset traffic view**. Compare exact **Status → error** (only **009**) with **tool error** (only **010**). These differ: one is a JSON-RPC error, the other a tool result with `isError:true`.
4. Reset again. Search `method:tools/call` and select **Timing evidence → Duration unavailable**: only **011** remains. Its response is not matched; missing duration does not mean zero milliseconds, timeout, failure, or a safe retry.

Reset the traffic view before the next step. The filters and sorting never alter the recording or call any endpoint.

## 3. Reconstruct the observed catalog timeline (3 minutes)

Use the recorded order in Traffic. Inspect the **Response** tab of frames **002** and **007** and the **Request** tab of **005**.

| Frame | Observation | Decision boundary |
| --- | --- | --- |
| 001 | Call before a catalog was observed | Do not apply a later schema retrospectively. |
| 002 | First matched `tools/list` result | The update schema requires sku and integer quantity. |
| 004 → 005 | Update call is outstanding when `notifications/tools/list_changed` appears | Its original arguments can still be reviewed; result comparison becomes uncertain. |
| 006 | Another call before a fresh catalog | The preceding catalog was invalidated as review evidence. |
| 007 | A fresh matched `tools/list` result | The update schema now additionally requires integer revision; lookup_batch appears. |

The tool surface retains **five historical definitions** across the two catalog observations. Repeated names produce review indicators in the aggregate surface (four ambiguous-name definition issues); they do not establish simultaneous duplicate tools. Request-time reviews use the catalog observation interval, not the flattened historical list.

## 4. Separate protocol outcomes from schema evidence (3 minutes)

Open **Tools → Recorded call evidence**. Choose the displayed frame number in **Recorded call**. Compare the three cards with this answer key.

| Frame | Protocol outcome | Request arguments | Result content |
| --- | --- | --- | --- |
| 1 | Result received | No prior definition | No prior definition |
| 3 | Result received | Does not match | Review note recorded |
| 4 | Result received | Matches observed schema | Catalog changed |
| 6 | Result received | No prior definition | No prior definition |
| 8 | Result received | Matches observed schema | Not reported |
| 9 | RPC error | Does not match | Not evaluated |
| 10 | Tool reported an error | Matches observed schema | Not evaluated |
| 11 | No matched response | Matches observed schema | Not evaluated |

There are eight tool-call frames. The request review is about retained arguments against an eligible observed schema, not whether the server authorized or executed the call. A missing output note, as on frame 8, is not an explicit result-content pass. A catalog-boundary skip is not a schema mismatch. Both the request and result may have been redacted before review.

## 5. Cross-check and measure (2 minutes)

Return to **Config review**. Under **Cross-check imported capture**, expect **Matching names: 2 / 3** and **lookup_batch** under names without a declaration match.

The name comparison is not authorization verification. An extra observed name is a reason to investigate the declaration and recording scope, not proof of an unauthorized capability.

Open **Metrics** and compare these recorded outcomes (p50/p95 use matched responses with usable source timestamps, including error responses):

| Tool | Requests | Matched | Unresolved | Errors | p50 / p95 |
| --- | ---: | ---: | ---: | ---: | --- |
| update_inventory | 4 | 4 | 0 | 1 | 25 / 160 ms |
| lookup_batch | 2 | 1 | 1 | 1 | 5 / 5 ms |
| read_inventory_file | 2 | 2 | 0 | 0 | 15 / 30 ms |

These are counts and timings of one tiny fictional recording, not uptime, network latency, a service-level breach, billing, or performance benchmarks.

## 6. Preview the exact handoff (2 minutes)

Return to Traffic. Filter `method:tools/call`, minimum 30 ms, slowest first as in step 2. Only three rows are displayed.

Select **Preview export**. The exact JSON includes **all 11 retained frames in original order**, not merely the three visible rows, plus the retained tool surface, metrics and four result review notes (one mismatch note and three catalog-evidence skips). In this build the capture-1 export does not carry the explicit per-call input review verdict array; retain your input-review conclusions in a separate investigation note.

Search this preview for the harmless fixture marker `FICTIONAL_REDACTION_TUTORIAL_ONLY`. It should be absent, while the first request's `access_token` field is `[REDACTED]`. Other fictional field values remain; a successful pattern-masking example is not proof that unknown sensitive data is removed. Only if the exact preview is appropriate to share, select **Download redacted JSON**.

For a separate low-disclosure printable brief, open **Preview export** again if needed, then choose **Preview count-only HTML**. It includes the same retained-row totals and counts all four output review notes (including skips), not raw labels or payloads. Aggregate counts may still be confidential.

All 11 frames being retained does not establish that the original source recording or any catalog is complete. The source timestamps, capture history, tool identity, end-to-end permissions and real outcomes have not been authenticated.

## Your investigation conclusion

Write an evidence-based note before proposing an action:

- Frame 3 recorded an update result whose input and output failed the observed schema checks.
- Frame 4 has a valid request-time argument review, but the changed catalog prevents a confident result comparison. Frame 6 also lacks eligible catalog evidence.
- Frame 9's missing revision is consistent with the refreshed schema and recorded RPC error; frame 11 has no matched response, so its outcome remains unknown.
- The static wildcard scope and extra observed tool name warrant examining actual client/server permission boundaries, authentication and human approval. Capture fresh catalog evidence before further reviews, make argument validation explicit in the client, and investigate state before retrying a write: a missing or malformed result does not guarantee no side effect occurred.

Do not treat this note as a certification or execute replay/retry commands from the recording. On real authorized sanitized evidence, verify the server implementation and operation state separately. Clear the configuration and capture workspace or reload the tab when finished. Downloads remain on your machine; clearing is not secure erasure.

## Reproduce the exercise as a test

From the source checkout with existing locked dependencies and a local Chromium-family browser:

```sh
bun run build:standalone
node --test tests/inventory-investigation.browser.test.mjs
```

The browser acceptance uses the actual file fixtures, loopback server and worker. It checks static report findings, traffic filters, observed catalog boundaries, input/output review labels, cross-check and metric counts, and that the downloaded JSON equals the exact preview. No MCP network access or mocked review results are needed.