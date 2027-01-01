# Contributing to MCPscope

MCPscope is a passive, local review workbench. Contributions should improve its static configuration scanner, recorded JSON-RPC inspection, schema checks, conservative correlation, accessibility and reproducibility. The application itself runs a local loopback server and worker; it must not launch a declared MCP server, execute a declared command, replay calls or probe configured endpoints. It is not a permission enforcement service, penetration-testing tool, or authenticated hosted application.

## Before opening a change

- Pick one concrete issue, explain the expected behavior and include a minimal, fictional reproduction. Keep unrelated refactoring separate.
- Use only synthetic configuration, captures, tool names, payloads, timestamps and credentials. Test strings should be clearly marked fake; use reserved `.invalid` URLs and inert command canaries. Tests must not contact these URLs or execute those canaries.
- Never commit or attach real MCP configurations, keys, credentials, organization names, personal records, or unreviewed exports. Automatic masking is not a privacy guarantee. If a vulnerability needs sensitive evidence, request a suitable private reporting channel from the maintainer instead of posting real data.
- Show what the proposed check observes and what it cannot establish. Do not describe heuristic scores as attack probabilities, matched responses as successful calls, or removed fingerprints as proven remediation.

## Reproduce development checks

Use Node.js 24+, Bun, and a locally installed Chromium-family browser. From the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run verify
```

Installation may need the package registry; the application and synthetic verification flows do not need model/API credentials or configured MCP endpoints. Keep the lockfile frozen for reproduction, and review dependency changes explicitly. If browser detection fails, set `CHROME_PATH` to the installed browser executable (not a URL); the browser tests do not download one.

To iterate on a focused change, use the following existing commands. Build the standalone bundles before running the HTTP, CLI or package checks together:

```sh
bun run test
bun run typecheck
bun run build:standalone
bun run test:http
bun run test:cli
node --test tests/standalone.test.mjs
node --test tests/browser.test.mjs
```

For an interactive check, run `bun run build` then `bun start`, open the printed `http://127.0.0.1:4317` (or selected local port) and try the fictional example. Stop with Ctrl+C. Do not expose the listener through a proxy or tunnel.

## Regression checklist

Use the relevant tests below and run the full gate before requesting review.

| Change | Evidence to include |
| --- | --- |
| Static scanner or rule priorities | [Scanner tests](../tests/scanner.test.mjs): supported input, bounded findings, deterministic fingerprints, inferred/unknown coverage, score/drift semantics and non-execution. |
| Capture or schema analysis | [Analysis tests](../tests/analysis.test.ts), [surface tests](../tests/surface.test.ts): invalid and ambiguous IDs, missing responses/timestamps, duplicate tool names, definition versus retained structured-output issues, and conservative compatibility labels. |
| Metrics | [Metrics tests](../tests/metrics.test.ts): matched/unresolved/error/timed denominators, missing timing evidence, retained JSON payload sizes, and small-sample limitations. |
| Local boundary, redaction or export | [HTTP boundary tests](../tests/server-boundary.test.mjs), [HTTP tests](../tests/server.test.mjs), [CLI tests](../tests/cli.test.mjs): loopback/Host/origin, input limits and deadlines, error paths, intentional masking, no overwrite, and no raw input in errors. Add specific negative cases for any boundary changed. |
| UI or package | [Browser tests](../tests/browser.test.mjs), [standalone tests](../tests/standalone.test.mjs): desktop/compact layouts, keyboard actions, stale input, clearing data, preview/download equality, no outbound page requests, and isolated Node-only package behavior. |

The [local security and verification model](local-security-model.md) maps current source boundaries to representative registered tests. These are review targets, not a claim that every conceivable case is already tested. If you cannot run a required check, say which one and why; do not present a skipped check as a pass.

## Pull request checklist

- Include the before/after behavior, exact reproduction commands, synthetic fixture and expected result. If you change a finding or report schema, explain version/coverage implications for existing artifacts.
- Report test outcomes, the Node/Bun/browser environment and any limitations. Keep any fixture report/screenshot free of real user data.
- Preserve the local loopback-only model, bounded processing, conservative evidence, no credential-required flows, and no silent changes to data sharing or retained-state behavior.
- CI, where configured, should run the existing verification gate with disposable synthetic inputs and no personal or application secrets. CI is for validation only; publishing packages, deploying a service, contacting third parties or making changes to live configurations is outside this review checklist.
- Ask for review with a small, reproducible diff and distinguish verified observations from proposals.

See [Development and verification](../README.md#development-and-verification), [Limits and trust boundary](../README.md#limits-and-trust-boundary), and the [MIT license](../LICENSE).
