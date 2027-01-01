# MCPscope

A local-first workbench for reviewing Model Context Protocol (MCP) configurations and analyzing recorded JSON-RPC traffic. MCPscope combines capture analysis with the original Blastmap static configuration scanner in one offline interface and CLI.

**MCPscope never executes declared MCP commands, connects to configured servers, or replays imported calls.** Designed for a trusted, single-user machine and fictional or authorized sanitized inputs. No accounts, database, API keys, external fonts, analytics or cloud deployment required.

## Quick start (portable preview)

**[Download the portable preview from GitHub Releases](https://github.com/AnshRoshan/mcpscope/releases)**. Pick the newest published prerelease containing a named `MCPscope-vX.Y.Z-preview.N.zip` asset. The GitHub “Latest” badge can exclude prereleases; use the Releases list, not an automatically generated “Source code” archive.

1. Install [Node.js 24 or newer](https://nodejs.org/) if needed.
2. Extract the named portable ZIP into a new folder. The automatically generated GitHub “Source code” ZIP is not the runnable package.
3. Optionally run `node verify-package.mjs` in the fresh extracted folder to verify file integrity (not authenticity).
4. Open a terminal in the extracted folder containing `server.mjs` and run:

   ```sh
   node server.mjs
   ```

5. Open **http://127.0.0.1:4317** and load the fictional configuration example. Stop the server with Ctrl+C.

No Bun, npm install, database, API keys or accounts are required for the portable preview. Each published release note records its exact version, supported workflows, verification results and SHA-256 for the downloadable asset. Check the release note rather than assuming an older ZIP contains current-source features. Newer packages may include `PACKAGE-PROVENANCE.json` (listed in the integrity manifest), which reports the exact hosted source commit and its reported source gate or explicitly marks a local package as source unknown/not asserted. Compare the report with trusted release notes; neither the report nor its included hash is proof of authenticity. If the extracted ZIP contains `launch.mjs`, the optional [foreground launcher](docs/portable-launch.md) can check readiness (`node launch.mjs --check`) or start on a chosen unused loopback port. The direct server command remains available. If the extracted ZIP contains the bundled examples folder, its START-HERE.md has complete offline exercises and sample commands using fictional inputs; no source checkout or download is needed for those examples.

## See the workbench

Actual screenshots from the published **v0.1.0-preview.6** Node-only portable ZIP, using the [fictional inventory investigation fixture](docs/examples/incident-inventory/README.md). The screenshots reflect the released package, not newer source-only features.

**Static configuration review**

![Static review results with a 22 out of 100 heuristic priority, two rule indicators and a capture-name cross-check matching two of three names](docs/images/configuration-review.jpg)

**Recorded traffic investigation**

![Traffic filtered to three recorded tool calls of at least 30 milliseconds, sorted slowest first at 160, 50 and 30 milliseconds, with schema notes and unverified evidence distinguished](docs/images/recorded-traffic.jpg)

**Recorded call evidence**

![Frame four shows a result was received, request arguments match the observed schema, and result content is not confirmed because the catalog changed before the response](docs/images/recorded-call-evidence.jpg)

## What you can do (current source)

The table describes current source. Published portable previews may differ; consult the notes on your chosen [release](https://github.com/AnshRoshan/mcpscope/releases) for included workflows. For a reproducible exercise, use the [fictional inventory investigation tutorial](docs/examples/incident-inventory/README.md) and its downloadable fixture. Recent source enhancements include [two-capture timing comparison](docs/capture-timing-comparison.md), [historical generic JSON-RPC batches](docs/legacy-batch-import.md), [offline saved-surface comparison](docs/offline-surface-compare.md), [retained finding triage](docs/report-interpretation.md), [count-only before/after configuration briefs](docs/comparison-brief.md), the built-in fictional inventory import draft, and the explicit request-input verdict breakdown in [count-only capture handoff](docs/capture-handoff.md). Newer source also includes [observed-duration bands](docs/capture-timing-comparison.md), [schema-review filters](docs/recorded-call-evidence.md), [native Codex MCP TOML inventory](docs/codex-config.md), the foreground launcher, and updated masking with [scanner rules compatibility](docs/saved-baselines.md). Current development also includes the [explicit native TOML browser inventory](docs/codex-config.md), [opt-in version 2 offline capture summaries](docs/offline-capture-cli.md#optional-request-input-review-counts-summary-version-2), [strict scoped relative-timing inspection](docs/traffic-investigation.md#inspect-relative-timing-and-overlapping-supplied-intervals), [paged catalog navigation](docs/recorded-call-evidence.md#navigate-retained-tool-definitions), and a fixed set of fictional examples packaged with the portable quickstart. Recent source updates also include [bounded explicit stdin](docs/offline-capture-cli.md#explicit-standard-input-for-pipelines), [recorded initialize fields](docs/traffic-investigation.md#inspect-observed-initialize-version-fields), [count-only timing handoffs](docs/traffic-investigation.md#share-a-two-capture-aggregate-comparison), [portability preflight comparison](docs/client-portability.md), and [workspace admission/retention visibility](docs/workspace-retention.md). These may require building from source until a named portable release explicitly includes them.

| Workflow | Evidence |
| --- | --- |
| Static configuration review | Declared tool capabilities, credential reference names, retained finding search/filter/sort/paging, priorities, pinned or imported saved-review baselines |
| Captured traffic | Correlated recorded requests and responses, explicit MCPorter scopes, [offline traffic filters and timing investigation](docs/traffic-investigation.md), [two-capture comparison](docs/capture-timing-comparison.md), scoped relative interval evidence, and invalid/unresolved/ambiguous IDs |
| Tool schemas and results | Paged retained catalog navigation, JSON Schema 2020-12 definition checks, request-time input verdicts, output review notes, and explicit unresolved catalog evidence; duplicate or masked names cannot establish a schema identity |
| Metrics | Recorded requests, matched and unresolved outcomes, observed durations, and sizes of retained redacted JSON |
| Surface comparison | Pin snapshots and compare additions, removals, changed properties, root constraints and ambiguous names |
| Reports | Preview/download redacted JSON and count-only printable capture HTML, including request-input verdict counts when reported; offline CLI summaries, printable static reviews and before/after briefs |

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

The resulting `dist/mcpscope-local-0.1.0/` includes the bundled browser and review worker, local server, CLI, a fixed set of eleven fictional example files, license/third-party notices and SHA-256 file manifest. A package built locally includes an explicit local-source-unknown provenance report; a local build does not assert that the hosted release gate passed. Copy or extract that folder on a machine with Node.js 24+, then run `node server.mjs` from it. No Bun or `npm install` required to use a prebuilt folder. Packaging refuses existing output directories; use `bun run build:standalone` and `node scripts/package-standalone.mjs --out NEW_DIRECTORY` for another package. Hashes verify file integrity, not authenticity or code signing.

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

- Configuration: JSON up to 200 KB, 100 servers, 200 tools per server, 1,000 declarations, 500 credential references and findings. Rules are heuristic review priorities, not a probability of harm. The separate native Codex TOML declaration inventory accepts only explicitly supplied MCP-only excerpts up to 64 KiB and 100 server declarations; it emits counts, not a risk score or baseline.
- Capture: JSON-RPC 2.0 object/array, tools/list response, tool array or JSONL up to 1 MiB / 1,000 messages plus an overall tool cap. 10 captures, 50 snapshots and 8 MiB total retained workspace. Correlation without directional/session evidence is conservative; unresolved and ambiguous IDs are not called successful. Durations require both usable source timestamps. Payload sizes are UTF-8 bytes of the retained JSON, not network byte counts. Matched-response means exclude missing responses.
- Automatic masking detects recognized credential patterns and names only. Static scopes, labels and arbitrary nonstandard secrets can remain. Schema checks operate on retained masked data and may differ from checks of the original. Export previews show the actual download; inspect all fields before sharing.
- Worker thread CPU/time/memory and input caps are resource controls, not an OS sandbox. Loopback/Host/origin checks, rate of one active review, bounded body deadline and worker processing deadline guard local review. This server is not authenticated multi-tenant hosting; do not expose it via reverse proxy, tunnel, or a public bind address. It cannot establish authorization, execute or replay MCP commands, probe endpoints, or certify safety.
- No application persistence: configuration and capture reports live in tab memory until cleared or the tab closes. Downloads are retained on disk by the user.

See the [local security and verification model](docs/local-security-model.md) for implemented boundaries, residual risks and their actual regression tests.

## Development and verification

```sh
bun install --frozen-lockfile --ignore-scripts
bun run verify
```

The full gate runs unit tests, TypeScript, the browser and isolated worker bundles, actual local HTTP boundary and worker checks, offline CLI checks, isolated Node-only package verification and real Chromium acceptance. Set `CHROME_PATH` to an already-installed Chromium-family browser if necessary; the tests do not download a browser, use real data, or contact configured MCP servers. Windows local acceptance includes desktop and compact mobile viewports, sample workflows, export equality and clearing, stale file reads, request limits, schema checks, and absence of outbound page requests. Published release notes identify which source commit and portable ZIP were verified on each platform; they are the record of each release, not a claim about untested current source.

For contributor guidance, see [Contributing](docs/CONTRIBUTING.md).

Maintainers can run the **Package verified local preview** workflow on main to produce a short-lived Actions artifact with the portable ZIP and SHA-256 file. It does not publish a tag or GitHub release.

## Provenance and license

Combines the original MCPscope and Blastmap prototypes. Original project MIT notice retained in [LICENSE](LICENSE); dependency licenses remain separate and are included in the prebuilt package. No third-party source archive or account-specific captured data was imported. This is a local review preview, not a security certification or production remote service.
