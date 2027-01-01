# MCPscope

Local-only MCP assurance workbench. Combines the original MCPscope capture-analysis prototype with Blastmap's static configuration scanner. Inspect before rollout, then inspect captured observations; no MCP servers are ever started, replayed or contacted.

## Start

Requirements: Node.js 24+ and Bun. Install dependencies, bundle the browser UI, start the loopback-only server:

    bun install --frozen-lockfile --ignore-scripts
    bun run build
    bun start

Open **http://127.0.0.1:4317**. The UI has configuration review, traffic, tool schemas, metrics, snapshots/diffs, static capability findings, and export previews. To clear data, use the per-view clear controls or reload the browser. Nothing is retained by the application across reloads (browser memory only); exported files are explicitly saved by the user.

## Workflow

1. Paste or select a JSON configuration (200 KB maximum; MCP server object, up to 100 servers, graph limited to 1,000 declarations and 500 credential references). Rule matches are heuristic review priorities, never a safety certificate, proof of exploitation or approval.
2. Review findings and credential reference names, optionally pin a baseline, rescan and compare. No command, arguments or endpoint is executed, installed or contacted.
3. Import JSON-RPC 2.0 capture data (tools/list, tool arrays, JSONL up to 1 MiB/1,000 messages, tool count capped at 1,000); inspect request/response pairs and schema findings. Duration only if both source timestamps exist. The retained data is pattern-masked before schema checks, so masking can affect results. Compare current capture tool names against declarations in the configuration view (exact name match only, not authentication).
4. Export only after reading the preview. Pattern-based masking is incomplete; arbitrary sensitive names, scopes, and nonstandard secret values may remain. Use synthetic or authorized sanitized inputs, not actual secrets. No website or remote endpoint is used.
5. Optional command-line preflight: node tools/blastmap.mjs scan ./local-config.json --artifact ./reports/review.json, or node tools/blastmap.mjs diff ./reports/before.json ./reports/review.json (ensure target folder exists). CLI processes inputs as data and does not initiate network calls nor execute configured commands.

## Verification

    bun test
    bun run typecheck
    bun run build
    node --test tests/server.test.mjs
    bun run test:browser

The browser test uses an installed Chromium-family browser in a temporary isolated profile (set CHROME_PATH if Chrome or Edge is not in a standard location). It starts its own ephemeral loopback server, intercepts non-local page requests, and uses fictional configuration/capture inputs only. It exercises config baseline drift, capture/tool/schema analysis, exact-name comparison, surface snapshots, exact JSON export/download, inline import errors, limits, cancellation and reload; no browser download, provider credentials or MCP server process is required.

Worker threads isolate input parsing and AJV validation from the serving process; CPU/time/memory and input caps are defensive resource controls, **not** an OS sandbox. Only fixed local UI assets and bounded same-origin requests from the loopback address are served. There is no database, no cloud account, no external font/analytics, no API key and no public serving mode. The localhost server is not user authentication: use a trusted single-user machine. Do not put it behind a public reverse proxy. Captures and configuration review results are held in application memory only; clearing a tab does not securely erase memory or browser-managed caches.

## Provenance

Derived from Ansh Roshan's existing generated MCPscope and Blastmap prototypes in the local AI_GENERATED archive. Original MCPscope license notice retained in LICENSE. Blastmap engine/CLI adapted from the same owner's local prototype; no third-party source archive or account-specific captured data imported. Dependencies retain their separate license terms. Initial integrated preview; no certification, production hardening or provider integration implied.
