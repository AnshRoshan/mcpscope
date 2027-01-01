# MCPorter recording import

**Verified in the integrated MCPscope candidate; not a claim about earlier releases.** Do not use the generic JSON/JSONL importer as a substitute for this explicit mode.

The [MCPorter recording format](https://github.com/openclaw/mcporter/blob/main/docs/record-replay.md#file-format) includes newline-delimited RPC messages with recording-only `_meta.dir`, `_meta.server` and `_meta.ts` information. The goal is to make independently recorded evidence easier to inspect in MCPscope, not to record or replay live traffic.

## Local workflow

1. In **Import capture**, explicitly select **MCPorter recording (JSONL)** rather than generic JSON/JSONL.
2. Use only a fictional or separately sanitized, authorized file. Give it a non-sensitive label and choose [mcporter.ndjson](examples/mcporter.ndjson) for this exercise.
3. Import it. The adapter creates separate review captures for the opaque recorded-server label and the initiator direction. Open each separately to inspect Traffic, Tools, Metrics and exports. MCPscope does not download or invoke MCPorter, start a configured server, read a saved configuration, or replay any message.

The recording's direction describes the recorder's local perspective: `send` and `recv` are opposite directions. Pair a response with the opposite-direction request only within the same recorded-server scope and the same typed request ID. The adapter should preserve source timestamps for timing and leave unsupported or ambiguous cases unresolved. It must not use original server labels as trustworthy identities; review output should use opaque labels such as server-1 and server-2. The original labels, lifecycle payload contents and recording metadata outside the supported fields should not leak into the reviewed RPC payloads.

## Verified results of the synthetic file

This handcrafted NDJSON fixture has 16 lines: 12 RPC messages plus four transport lifecycle markers. No MCPorter run produced it, and no real organization, path, server endpoint or credential appears in it. The two fictional server labels are assigned opaque aliases in first-seen order.

| Review capture | Matched frames | Original observation |
| --- | ---: | --- |
| server-1 / send | 2 | List ID 1: 20 ms; read_note ID 7: 40 ms, integer count matches this scope's output schema. |
| server-1 / recv | 1 | Inbound ping with numeric ID 7: 10 ms. It does not collide with the outbound call of the same ID. No tools/list response is observed here. |
| server-2 / send | 3 | List ID 1: 9 ms; read_note numeric ID 7: 70 ms; read_note string ID "7": 25 ms. The string and numeric IDs are independent. |

The first and second servers expose a tool with the same name but different output schemas (integer count versus string title). In server-2's string-ID result, title is deliberately an integer: the single schema issue is at `/result/structuredContent/title`. The matched RPC response remains protocol-successful; a schema issue does not turn it into a matched RPC error. In the two outgoing scopes, read_note metrics remain separate (one versus two matched tool calls; server-2 p50 25 ms and p95 70 ms). The reverse-direction ping is not a tool-call metric.

The lifecycle markers (`$transport/start` and `$transport/close`) are diagnostics only, not RPC request frames. Each recorded server has a start marker before all of its requests and responses and a close marker after them. These markers do not prove actual connection identity or session continuity. A request/response crossing a marker requires conservative handling, not an assumed session reset or confident pairing. Returned provenance is `format: "mcporter"`, an opaque server label, the initiator direction and `sessionContinuity: "unknown"`; each scope reports two lifecycle markers. The adapter must not fabricate session boundaries from marker order.

A matched tools/list result can supply an observed surface in its scope. The reverse ping scope has no observed catalog (surface coverage unknown), no tool-call metrics, and is excluded from configured-server name comparison. Neither an absent catalog nor an omitted page proves tool removal or a complete tool list. Compare snapshots only with compatible recorded-provenance scopes and known coverage; do not conflate same-name tools across servers or assume opaque server aliases identify the same server across imports.

## Supported recorded subset

Explicit mode requires well-formed recorded metadata including a usable ISO timestamp and string or safe-integer JSON-RPC IDs. Null or otherwise uncorrelatable strict-mode IDs, malformed/mixed metadata, and lifecycle-only input are currently rejected rather than guessed. Imports must fit 1 MiB, 1,000 records, ten scopes and the bounded aggregate workspace. Earlier releases do not have this explicit mode.

## Privacy and limitations

Real recordings may include private arguments, tool results, metadata, labels or credentials. Keep originals separate, sanitize before importing and review all exported fields. Masking is incomplete and a successful import is not proof that the file is safe to share. Use the explicit mode only when the recorded format is known; an opaque alias is not verified identity, and reconstructed correlation is not evidence of permission enforcement, actual dispatch or replay safety.

The generic import path does not use MCPorter recording metadata to establish timings or scopes. The fixture passed the real loopback /api/capture worker, Chromium file import, per-scope redacted export preview and download, and reverse-direction configuration-comparison exclusion, without outbound page requests. Each download matched its own preview.
