# Offline capture review CLI

**Availability:** current source and later portable packages that explicitly include this workflow. Not in the v0.1.0-preview.5 ZIP.

Use this when you want counts from a sanitized recording without opening a browser or starting a server. It runs the bundled capture worker directly in a separate Node.js thread, not a proxy or a replay tool. In a complete portable download with this feature, Node.js 24+ is the only prerequisite. For a source checkout, first install the locked development dependencies and run `bun run build:standalone`.

From the repository root:

```sh
node tools/capture-review.mjs docs/examples/capture.json
node tools/capture-review.mjs docs/examples/mcporter.ndjson --format mcporter
node tools/capture-review.mjs docs/examples/capture.json --out review-summary.json
```

The examples live [in the source repository](examples/README.md); in an extracted portable package, supply the path to your own sanitized local fixture. No credentials, configuration discovery, external endpoints or network service required. Use local storage, not a network-mounted drive.

- Default `generic` accepts the same JSON / JSONL shapes as the workbench. Explicit `--format mcporter` uses recorded direction, per-record timestamps and independent scopes. Format is never guessed from a filename.
- The machine-readable `mcpscope.capture-summary/1` result has one row per scope. Each row contains frame counts by protocol status; observed versus unavailable duration counts; catalog observation status and definition count; anomaly, definition violation, heuristic finding and output review note counts. The output review note count includes skipped validation and individual findings; it is neither a unique failed-call count nor conformance evidence. Counts of definitions are per scope, not globally deduplicated tools; a pending request is not a timeout. A completed protocol response can still have a schema issue.
- The fictional generic example yields three frames (two OK, one pending), two observed durations and a paginated catalog. The explicit recorder example yields three scopes with two, three and one frame; the second includes one output review note. Recorder `server-N` aliases and direction describe this recording only; they cannot identify a server or session across files. Explicitly empty and unobserved catalogs are different.
- The summary excludes filenames, actual server names, tool names, method names, timestamps, IDs, elapsed durations, payloads, individual issues and descriptions. Statistical counts can still be sensitive. It is a **summary**, not a reusable saved capture or baseline; it cannot be used to reconstruct traffic.
- Input is a caller-selected regular UTF-8 file up to 1 MiB, with existing parser, scope, worker and response limits. Directory, URL and UNC paths are not accepted. `--out` exclusively creates one new file; existing files are never replaced. A write failure after creation may leave that new file incomplete. No raw capture is saved. With no `--out`, stdout contains exactly one JSON object. With `--out`, stdout stays empty.
- Exit **0** for success/help and **1** for invalid input, worker failure, or output failure. Failure writes a fixed JSON diagnostic to stderr without raw input or paths. Exit 0 is not a passing security gate, a claim of runtime safety or proof of a complete catalog. Inspect any shared output.
