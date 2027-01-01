# Downloadable fictional examples

Save [config.json](config.json) and [capture.json](capture.json) as files (use GitHub's Raw view if needed). They describe a made-up helpdesk, with no actual server, network address, command, credentials, tickets or personal data. The capture is a five-message JSON array, not a live recording.

New portable packages include a fixed set of fictional example files under `examples/`; their START-HERE.md supplies runnable commands and expected counts offline. Earlier published ZIPs may not contain these examples. The `config-reduced.json` fixture removes the declared write tool from `config.json` for the static review comparison exercise. This is not evidence of live remediation.

## Import and compare

With MCPscope running locally (see the [quickstart](../quickstart.md)):

1. Open **Configuration review**, choose config.json, and select **Run static review**. Expect one high **injection-write** finding, priority **15/100**, one server declaration and two declared triples. The scanner flags a possible read-to-write path from read_ticket to update_ticket, not an observed exploit.
2. Select **Import capture**, give it any sample name, choose capture.json, and select **Import capture**. Traffic should contain three request frames: tools/list (matched, 10 ms), read_ticket (matched, 25 ms) and lookup_ticket (pending, no response or duration). No schema issue is expected for the retained read_ticket result.
3. Open **Tools**. Two definitions are observed, but **Pagination observed** means the capture does not establish a complete catalog. The example intentionally includes a nextCursor with no later page. All three request frames are retained in this small import; frame coverage and tool-surface coverage are different.
4. Open **Metrics**. read_ticket has one matched request and p50/p95 of 25 ms; lookup_ticket has one unresolved request and no timing or output-byte average. The tools/list frame is not a tool-call metric.
5. Return to **Config review**. **Matching names** should show **1 / 2** and **Names without declaration match** should list lookup_ticket. The declared update_ticket is not in the observed page; this does not establish that it was removed, blocked or unavailable.

## Reproduce the static report

From the source repository root, using Node.js 24+ and fresh output names:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --artifact example-review.json --out example-review.html --fail-on high
```

Expect exit code **2** (high heuristic threshold matched), with the JSON and HTML reports created. This is an expected exit after writing reports, not a CLI failure. The capture file is imported using the browser, not the static configuration CLI. Neither workflow executes the declared tools or contacts a server.

See [report interpretation](../report-interpretation.md) for what priorities, correlation and export coverage do and do not establish.

## An end-to-end investigation

Try the [fictional inventory incident tutorial](incident-inventory/README.md) to practice timestamped traffic filters, pre/post catalog evidence, request-time schema review, static declaration cross-check, metrics and the complete redacted export. It uses two self-contained files, with no real endpoint or command. Current source includes **Load fictional inventory tutorial** in the generic capture import dialog, which fills the recording draft without automatically importing it or running a configuration review. The downloadable files remain available for older packages (including preview.6, which lacks the built-in draft button) and the manual configuration step.