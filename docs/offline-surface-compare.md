# Compare two saved capture surfaces from the command line

**Availability:** source and later portable packages explicitly including this command. It is not available in the v0.1.0-preview.6 ZIP.

Use this workflow for a headless CI or local review of two deliberately selected, sanitized [capture-1 artifacts](saved-surfaces.md). It invokes the same saved-surface validator and structural comparator used by Diff, through the bundled local worker rather than a server. It does not reconstruct traffic, infer permission, replay calls or connect to MCP servers. Node.js 24+ is sufficient in a complete portable folder; build a source checkout using `bun run build:standalone` first.

From the source checkout, try the fictional observed and paged-empty surface examples:

```sh
node tools/surface-compare.mjs docs/examples/saved-surfaces/observed.json docs/examples/saved-surfaces/paged-empty.json
node tools/surface-compare.mjs docs/examples/saved-surfaces/observed.json docs/examples/saved-surfaces/paged-empty.json --out comparison-summary.json
```

The first artifact contains one retained tool definition; the second contains an empty, paginated observation. The summary reports one `notObservedAfterUnconfirmed` note, **not a proven removal**. Reverse the inputs to see one `notObservedBeforeUnconfirmed` note. In a portable folder, substitute paths to separately obtained sanitized files; the source examples need not be included.

- The fixed `mcpscope.saved-surface-comparison/1` JSON schema has independent unauthenticated evidence metadata, per-file observed catalog/retained-frame coverage and counts, and four note-count categories. `sharedNameFieldDifferenceNotes` counts structural field observations for unique shared names. `indeterminateNotes` counts masked fields/identities or names that cannot be paired. A single definition may have several notes. These counts are not distinct failed tools, confirmed changes, or a compatibility gate.
- Both inputs must be valid capture-1 JSON with an observed tool surface; absent-catalog artifacts are rejected, distinct from a valid empty catalog. A retained-frame count does not establish full source or catalog coverage. Even identical supplied files do not establish server identity, equivalence of the underlying deployments, or verified compatibility.
- Each selected regular UTF-8 file is limited to 1 MiB. Both are projected and compared in one bounded local worker, using existing structural limits. Output is a single low-disclosure JSON object (no tool names, schemas, paths, IDs, timestamps, frame payloads, metrics, issue text or original server labels). Counts may still be sensitive; inspect before sharing.
- By default stdout contains exactly one JSON object. `--out` creates a new file in an existing directory without overwriting. If a later write fails, that new file may be incomplete; errors produce a fixed JSON diagnostic on stderr. Exit **0** means a comparison was produced or help shown; exit **1** means invalid invocation, inputs, review limits, worker or output failure. There is no pass/fail compatibility threshold.

Use local storage; do not provide URLs, UNC paths, private credentials or entire personal configuration files. This command accepts only two explicit saved capture artifacts, not live servers, raw recordings or scanner reports.
