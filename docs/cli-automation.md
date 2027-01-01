# Offline automation with a count-only scan summary

**Availability:** current source and the v0.1.0-preview.6 portable ZIP (earlier preview.5 does not include this workflow).

From the source checkout, try the fictional review:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --summary-json
```

This produces exactly one JSON record on stdout. In the checked-in example, the review priority is 15/100, with one retained high-severity finding and two declarations. Without a threshold, `gate.outcome` is `not-requested`.

For an intentional threshold match:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --summary-json --fail-on high
```

The fictional example exits **2** with `gate.outcome: "matched"`. This example is expected to trigger the threshold; it is not a command failure. The command can also write the full artifact and HTML report to new explicit destinations with `--artifact` and `--out`. Never overwrite or share a detailed report without inspecting it.

## Contract

`summaryVersion: 1` distinguishes the automation format from `reportSchemaVersion` and the independent scanner `rulesVersion`. The summary includes priority score, retained finding count, per-severity counts, declaration/environment-reference counts, inferred server count and truncation status. It contains no resource/tool names, credential references, paths, findings or fingerprints. HTTP declaration hints and portable selection counts remain in the ordinary human-readable scan and detailed artifact; the automation summary is not a substitute for those reports.

| Exit | Gate outcome | Meaning |
| --- | --- | --- |
| 0 | not-requested | Review completed; no threshold requested. |
| 0 | no-match | No retained finding meets the threshold and coverage was not truncated. |
| 2 | matched | At least one retained finding meets the threshold. |
| 3 | inconclusive | No retained finding meets the threshold, but additional findings were omitted. |
| 1 | no successful summary | Command, input, file limit or output operation failed. Structured error on stderr. |

The score is a heuristic priority, never a probability of harm or safety certification. `coverageTruncated: true` remains visible even when an ungated review exits zero or a retained finding meets the gate.

## Separate client portability preflight

Before reusing a sanitized editor configuration in portable Copilot, run:

```sh
node tools/blastmap.mjs portability docs/examples/editor-portability.json
```

See [portability guidance](client-portability.md) for the distinction between file-level and per-server count-only hints. It has no gate or risk score, performs no automatic conversion, and returns zero when it produces valid guidance, even when review is needed.

In a Node-only portable folder, substitute a path to a small independently sanitized JSON file. Do not assume the source checkout's example directory is included in a portable download. Neither command connects to configured endpoints or launches declared MCP server commands.

For a low-disclosure printable comparison of two previously saved static artifacts, use the [count-only comparison brief](comparison-brief.md). It is intentionally separate from score gates and detailed fingerprint diff.
