# Printable before/after configuration review brief

**Availability:** current source or a later portable package explicitly containing `diff-report`. Not in the v0.1.0-preview.6 ZIP.

This command is an offline, count-only alternative to detailed fingerprint comparison or an individual HTML review. It accepts two **already exported, valid static review JSON artifacts**, in before/after order. It never scans a new raw configuration, imports a capture, or contacts a configured endpoint. Run both scans separately first if you need new artifacts.

From a repository checkout, using the fictional configuration example:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --artifact before-review.json
```

Choose an independently reviewed sanitized second configuration and save a new JSON file for it. For an intentionally empty fictional configuration, its contents can be `{"mcpServers":{}}`.

```sh
node tools/blastmap.mjs scan after-config.json --artifact after-review.json
node tools/blastmap.mjs diff-report before-review.json after-review.json review-comparison.html
```

The last command reads each artifact within the 1 MiB UTF-8 input limit, validates the structures and severity arithmetic, and requires matching schema/rules version labels. These checks do not authenticate the artifacts or prove they refer to the same configuration. It writes to a new file only; existing input or output files are never overwritten. Exit 0 means the brief was produced, including when coverage is incomplete. Exit 1 means validation, invocation, input or output failed. Review any incomplete output before distribution.

Open the resulting HTML directly in a browser. Print or save as PDF using its built-in light print layout. No server, JavaScript, network, login, external assets or browser plug-in are needed. A portable source-less folder requires two previously exported artifacts; the repository example directory is not included by default.

## Interpreting the counts

- **Only before / in both / only after** are membership counts of retained finding fingerprints. The fingerprints themselves are never output. Differences are not proof of fixed, new or persistent vulnerabilities.
- **Severity differs within overlap** counts shared fingerprints with different supplied severity labels. Treat them as a discrepancy requiring review, not a verified rule change.
- **Severity and priority delta** is after minus before; priorities are capped heuristic sums, not measured security improvement or probability. A score at its cap can conceal real differences in finding counts.
- **Coverage** explicitly states whether either artifact reported omitted findings. Comparable labels and a nontruncated artifact still do not establish complete tool catalogs or runtime coverage.
- **Optional declaration metadata** uses *Not reported* for absent evidence, not zero. Counts describe declared HTTP hints and portable tool-selection filters; they do not verify credentials, authorization, runtime tools or client policy.

Unlike `diff` or an individual `report`, this brief omits raw fingerprints, scope, names, credentials, paths, raw version labels, titles and other user-supplied strings. It is not guaranteed anonymization: aggregate operational counts may be confidential, and browsers may include a local file path in printed headers or footers. Inspect the brief and any PDF before sharing with authorized recipients. Use the detailed artifacts privately for technical follow-up.
