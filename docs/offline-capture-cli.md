# Offline capture review CLI

**Availability:** the default version 1 summary is available in current source and portable preview.6 (earlier preview.5 does not include this workflow). Version 2 and explicit stdin input below are available in current source; use a portable version that explicitly includes each option.

Use this when you want counts from a sanitized recording without opening a browser or starting a server. It runs the bundled capture worker directly in a separate Node.js thread, not a proxy or a replay tool. In a complete portable download with this feature, Node.js 24+ is the only prerequisite. For a source checkout, first install the locked development dependencies and run `bun run build:standalone`.

From the repository root:

```sh
node tools/capture-review.mjs docs/examples/capture.json
node tools/capture-review.mjs docs/examples/mcporter.ndjson --format mcporter
node tools/capture-review.mjs docs/examples/capture.json --out review-summary.json
```

The examples live [in the source repository](examples/README.md). In a portable folder that includes the reviewed fictional `examples/` files, use the relative paths from its `START-HERE.md` (without the `docs/` prefix). For older packages or your own recording, supply the explicit path to a sanitized local fixture. No credentials, configuration discovery, external endpoints or network service required. Use local storage, not a network-mounted drive.

- Default `generic` accepts the same JSON / JSONL shapes as the workbench. Explicit `--format mcporter` uses recorded direction, per-record timestamps and independent scopes. Format is never guessed from a filename.
- The machine-readable `mcpscope.capture-summary/1` result has one row per scope. Each row contains frame counts by protocol status; observed versus unavailable duration counts; catalog observation status and definition count; anomaly, definition violation, heuristic finding and output review note counts. The output review note count includes skipped validation and individual findings; it is neither a unique failed-call count nor conformance evidence. Counts of definitions are per scope, not globally deduplicated tools; a pending request is not a timeout. A completed protocol response can still have a schema issue.
- The fictional generic example yields three frames (two OK, one pending), two observed durations and a paginated catalog. The explicit recorder example yields three scopes with two, three and one frame; the second includes one output review note. Recorder `server-N` aliases and direction describe this recording only; they cannot identify a server or session across files. Explicitly empty and unobserved catalogs are different.
- The summary excludes filenames, actual server names, tool names, method names, timestamps, IDs, elapsed durations, payloads, individual issues and descriptions. Statistical counts can still be sensitive. It is a **summary**, not a reusable saved capture or baseline; it cannot be used to reconstruct traffic.
- Path input is a caller-selected regular UTF-8 file up to 1 MiB, with existing parser, scope, worker and response limits. Directory, URL and UNC paths are not accepted. `--out` exclusively creates one new file; existing files are never replaced. A write failure after creation may leave that new file incomplete. No raw capture is saved. With no `--out`, stdout contains exactly one JSON object. With `--out`, stdout stays empty.
- Exit **0** for success/help and **1** for invalid input, worker failure, or output failure. Failure writes a fixed JSON diagnostic to stderr without raw input or paths. Exit 0 is not a passing security gate, a claim of runtime safety or proof of a complete catalog. Inspect any shared output.

## Explicit standard input for pipelines

Pass the literal `-` as the input instead of a path to read one complete, sanitized recording from a pipe or redirected standard input. This does not execute the upstream program, discover any file, automatically choose a format, or connect to a service. For example, in a POSIX shell:

```sh
node tools/capture-review.mjs - < docs/examples/capture.json
node tools/capture-review.mjs - --format mcporter --summary-version 2 < docs/examples/mcporter.ndjson
```

On PowerShell 7.4+ you can use a native byte-producing pipeline, for example:

```powershell
node -e "process.stdout.write(require('node:fs').readFileSync('docs/examples/capture.json'))" | node tools/capture-review.mjs -
```

Older shells may transcode native pipes; use the direct file argument when byte preservation is uncertain. In a prebuilt folder with the fictional examples, omit the `docs/` prefix. The literal stdin flag is explicit: a file named `-` on disk can still be selected as `./-`.

Standard input has the same 1 MiB strict UTF-8 byte limit as file input and must reach EOF within **five seconds** (total, not reset by incoming chunks). An empty, over-limit, malformed UTF-8, timed-out or interactive terminal input is refused with a fixed `STDIN` diagnostic and no summary. A separate bounded worker then reviews the complete recording; malformed recording syntax still produces the existing `REVIEW` diagnostic. Exit 1 never creates the requested new output for a rejected input. `--out` still requires a new local filename and refuses existing files or `-` as its destination. Default summary and v2 behavior are identical to the same bytes read from a file.

## Optional request-input review counts (summary version 2)

The default output is unchanged; existing scripts can continue consuming `mcpscope.capture-summary/1`. Explicitly opt into `mcpscope.capture-summary/2`:

```sh
node tools/capture-review.mjs docs/examples/capture.json --summary-version 2
node tools/capture-review.mjs docs/examples/mcporter.ndjson --format mcporter --summary-version 2
node tools/capture-review.mjs docs/examples/legacy-batch.jsonl --summary-version 2 --out historical-summary-v2.json
```

Version 2 preserves the format and existing per-scope fields and adds one `inputReview` object to each scope, plus explanatory note text. For example, the [fictional historical batch](examples/legacy-batch.jsonl) reports:

```json
{
  "coverage": "all-retained-requests-reported",
  "retainedToolCallRequests": 2,
  "reported": 2,
  "valid": 1,
  "invalid": 1,
  "skipped": 0,
  "unreported": 0
}
```

The denominator is all retained non-notification `tools/call` request rows in that scope, including pending, ambiguous or error outcomes. Each count uses an explicit request-time worker verdict attributed to one eligible row, never a tool name or RPC ID.

- `all-retained-requests-reported`: an explicit recognized verdict was provided for every eligible retained request. Reviews may still be skipped; this does not certify recording completeness or that validation passed.
- `partially-reported`: some but not all eligible requests have recognizable verdicts. Unreported is the number without one; it is not an invalid or skipped count.
- `not-reported`: eligible request rows exist, but no reliable verdicts are attributable (e.g. an older worker with no review metadata, malformed or duplicate records, or unrecognized status/reason pairs). Valid, invalid and skipped are **null**, not zero. `reported` is zero attributable verdicts and `unreported` equals the eligible count.
- `no-retained-tool-calls`: no eligible requests to summarize; verdict counts are null, and retained, reported and unreported counts are zero. A scope can contain catalog or other protocol frames without any tool calls.

When verdicts exist, `valid + invalid + skipped = reported` and `reported + unreported = retainedToolCallRequests`. Count categories do not overlap. A skipped check or missing verdict is not a match or mismatch. A valid request-input verdict applies only to retained argument evidence and its eligible request-time schema; it does not establish protocol success, output conformance, authorization or safe execution. The existing output-review note count (which may include skips) remains separate; no output-pass count is inferred. Scope identities are recording-local and the summary does not merge independent MCPorter scopes.

Version 2 still returns counts and fixed labels only, without review strings, arguments, IDs or names. It uses the same worker, input limits, exclusive output-file behavior and exit codes as version 1. Review aggregate counts before sharing. For authorized deeper review, consult the [recorded call evidence panel](recorded-call-evidence.md) in the local workbench.
