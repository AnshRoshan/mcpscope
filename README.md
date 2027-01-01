# MCPscope

A local-first workbench for reviewing Model Context Protocol (MCP) configurations and analyzing recorded JSON-RPC traffic. MCPscope combines capture analysis with the original Blastmap static configuration scanner in one offline interface and CLI.

**MCPscope never executes declared MCP commands, connects to configured servers, or replays imported calls.** Designed for a trusted, single-user machine and fictional or authorized sanitized inputs. No accounts, database, API keys, external fonts, analytics or cloud deployment required.

## See the workbench

Actual v0.1.0-preview.2 screenshots using fictional example data only.

![MCPscope configuration review showing six heuristic findings, priority math and one of two matching tool names](docs/images/configuration-review.jpg)

![MCPscope traffic capture showing two matched frames, one pending call and observed durations](docs/images/recorded-traffic.jpg)

## What you can do (current source)

The table describes repository source. The preview.6 ZIP covers explicit MCPorter scoped import, saved-review baseline and [saved capture surface](docs/saved-surfaces.md) import, HTTP declaration hints, [client portability preflight](docs/client-portability.md), [count-only scan automation](docs/cli-automation.md), [offline capture summary CLI](docs/offline-capture-cli.md), [Traffic investigation](docs/traffic-investigation.md), [recorded-call schema evidence](docs/recorded-call-evidence.md), [count-only printable capture handoffs](docs/capture-handoff.md), and [severity-indexed static reports](docs/static-report-handoff.md). Follow the [fictional inventory investigation tutorial](docs/examples/incident-inventory/README.md) with the downloadable fixture. Newer source-only workflows include [two-capture timing comparison](docs/capture-timing-comparison.md), [historical generic JSON-RPC batches](docs/legacy-batch-import.md), [offline saved-surface comparison](docs/offline-surface-compare.md), [retained finding triage](docs/report-interpretation.md), [count-only before/after configuration briefs](docs/comparison-brief.md), and the built-in fictional inventory import draft. These six additions are not included in the preview.6 ZIP; build from source or use a later portable release explicitly containing them.

| Workflow | Evidence |
| --- | --- |
| Static configuration review | Declared tool capabilities, credential reference names, retained finding search/filter/sort/paging, priorities, pinned or imported saved-review baselines |
| Captured traffic | Correlated recorded requests and responses, explicit MCPorter scopes, [offline traffic filters and timing investigation](docs/traffic-investigation.md), [two-capture comparison](docs/capture-timing-comparison.md), and invalid/unresolved/ambiguous IDs |
| Tool schemas and results | JSON Schema 2020-12 definition checks, request-time input verdicts, output review notes, and explicit unresolved catalog evidence; duplicate or masked names cannot establish a schema identity |
| Metrics | Recorded requests, matched and unresolved outcomes, observed durations, and sizes of retained redacted JSON |
| Surface comparison | Pin snapshots and compare additions, removals, changed properties, root constraints and ambiguous names |
| Reports | Preview/download redacted JSON and count-only printable capture HTML; offline CLI summaries and severity-indexed static configuration print reports |

## Quick start (portable preview)

**[Download MCPscope v0.1.0-preview.6](https://github.com/AnshRoshan/mcpscope/releases/download/v0.1.0-preview.6/MCPscope-v0.1.0-preview.6.zip)** (267 KB).

1. Install [Node.js 24 or newer](https://nodejs.org/) if needed.
2. Extract the named portable ZIP into a new folder. The automatically generated GitHub “Source code” ZIP is not the runnable package.
3. Optionally run `node verify-package.mjs` in the fresh extracted folder to verify file integrity (not authenticity).
4. Open a terminal in the extracted folder containing `server.mjs` and run:

   ```sh
   node server.mjs
   ```

5. Open **http://127.0.0.1:4317** and load the fictional configuration example. Stop the server with Ctrl+C.

No Bun, npm install, database, API keys or accounts are required for the portable preview. The v0.1.0-preview.6 source passed the full verification gate on Windows, Ubuntu and macOS; the exact published ZIP was independently smoke-tested on Windows and Linux x86-64. The [release page](https://github.com/AnshRoshan/mcpscope/releases/tag/v0.1.0-preview.6) includes the asset SHA-256 for integrity verification.

## Quick start (build from source)

Requirements: Node.js 24+ and Bun. From the repository root:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build
bun start
```

Open **http://127.0.0.1:4317**. If port 4317 is occupied, set the `PORT` environment variable to an unused local port before starting. The server binds only to `127.0.0.1`. Stop with Ctrl+C.

### Try it without a real MCP configuration

1. In **Configuration review**, load the fictional example and select **Run static review**. Explore findings and pin a baseline.
2. Select **Import capture → Load fictional example → Import capture**, then examine Traffic, Tools and Metrics. In Configuration review, compare the captured tool names against explicit declarations.
3. Pin the tool surface, import a different sanitized surface, and select before/after snapshots in Diff. Structural changes are review indicators, not a formal proof of backward compatibility.
4. Preview exports before downloading. Clearing the view or reloading removes application-held data from the tab; it does not securely erase device memory or previously exported files.

### Prebuilt local folder (Node only)

Developers can create a portable folder from the frozen checkout:

```sh
bun run package:local
```

The resulting `dist/mcpscope-local-0.1.0/` includes the bundled browser and review worker, local server, CLI, license/third-party notices and SHA-256 file manifest. Copy or extract that folder on a machine with Node.js 24+, then run `node server.mjs` from it. No Bun or `npm install` required to use a prebuilt folder. Packaging refuses existing output directories; use `bun run build:standalone` and `node scripts/package-standalone.mjs --out NEW_DIRECTORY` for another package. Hashes verify file integrity, not authenticity or code signing.

See [input compatibility](docs/compatibility.md) for supported client JSON shapes, native selection metadata and current capture limitations. The explicit [MCPorter import mode](docs/mcporter-import.md) adds independent recorded scopes without replaying or contacting endpoints.

## CLI static preflight

From the source checkout root, use the bundled fictional configuration and a new output folder:

```sh
node -e "require('node:fs').mkdirSync('mcpscope-readme-output')"
node tools/blastmap.mjs scan docs/examples/config.json --artifact mcpscope-readme-output/review.json --out mcpscope-readme-output/review.html
node tools/blastmap.mjs report mcpscope-readme-output/review.json mcpscope-readme-output/rendered.html
```

Run this separately; the expected exit code is 2 because the fictional configuration has a high finding:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --fail-on high
```

For a reproducible before/after diff, follow the [CLI exercise](docs/quickstart.md#repeatable-cli-review). If the output folder already exists, choose a new folder name in the commands.

Use distinct, new output filenames in existing folders; existing files are not overwritten. Predictable output conflicts are rejected before writing. If a later filesystem error occurs, PARTIAL_OUTPUT identifies any newly created outputs and whether they are complete; the two outputs are not an atomic transaction. `--fail-on` is a static heuristic gate: exit 0 if no matching severity and finding coverage is not truncated, 1 on invalid input/operation, 2 when the threshold is reached, 3 when truncated coverage makes the threshold inconclusive. Diff requires matching rules and schema versions; removed fingerprints do not prove remediation. CLI reports and the browser are entirely local.

For three hands-on fictional exercises, see the [Quickstart guide](docs/quickstart.md), or [download fictional example files](docs/examples/README.md) to practice direct file import. For coverage, evidence and metric denominators, see [Interpreting reports](docs/report-interpretation.md) and [Reusing saved baselines](docs/saved-baselines.md).

## Limits and trust boundary

- Configuration: JSON up to 200 KB, 100 servers, 200 tools per server, 1,000 declarations, 500 credential references and findings. Rules are heuristic review priorities, not a probability of harm.
- Capture: JSON-RPC 2.0 object/array, tools/list response, tool array or JSONL up to 1 MiB / 1,000 messages plus an overall tool cap. 10 captures, 50 snapshots and 8 MiB total retained workspace. Correlation without directional/session evidence is conservative; unresolved and ambiguous IDs are not called successful. Durations require both usable source timestamps. Payload sizes are UTF-8 bytes of the retained JSON, not network byte counts. Matched-response means exclude missing responses.
- Automatic masking detects recognized credential patterns and names only. Static scopes, labels and arbitrary nonstandard secrets can remain. Schema checks operate on retained masked data and may differ from checks of the original. Export previews show the actual download; inspect all fields before sharing.
- Worker thread CPU/time/memory and input caps are resource controls, not an OS sandbox. Loopback/Host/origin checks, rate of one active review, bounded body deadline and worker processing deadline guard local review. This server is not authenticated multi-tenant hosting; do not expose it via reverse proxy, tunnel, or a public bind address. It cannot establish authorization, execute or replay MCP commands, probe endpoints, or certify safety.
- No application persistence: configuration and capture reports live in tab memory until cleared or the tab closes. Downloads are retained on disk by the user.

## Development and verification

```sh
bun install --frozen-lockfile --ignore-scripts
bun run verify
```

The full gate runs unit tests, TypeScript, both production bundles, actual local HTTP boundary and worker checks, offline CLI checks, isolated Node-only package verification and real Chromium acceptance. Set `CHROME_PATH` to an already-installed Chromium-family browser if necessary; the tests do not download a browser, use real data, or contact configured MCP servers. Windows local acceptance includes desktop and compact mobile viewports, sample workflows, export equality and clearing, stale file reads, request limits, schema checks, and absence of outbound page requests. The v0.1.0-preview.6 full gate passed on hosted Windows, Ubuntu and macOS. The exact published ZIP was independently smoke-tested on Windows and Linux x86-64.

For contributor guidance, see [Contributing](docs/CONTRIBUTING.md).

Maintainers can run the **Package verified local preview** workflow on main to produce a short-lived Actions artifact with the portable ZIP and SHA-256 file. It does not publish a tag or GitHub release.

## Provenance and license

Combines the original MCPscope and Blastmap prototypes. Original project MIT notice retained in [LICENSE](LICENSE); dependency licenses remain separate and are included in the prebuilt package. No third-party source archive or account-specific captured data was imported. This is a local review preview, not a security certification or production remote service.
