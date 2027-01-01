# Native Codex MCP TOML declaration inventory

Review a deliberately selected, fictional or independently sanitized **MCP-only excerpt** from the native Codex configuration:

```sh
node tools/blastmap.mjs codex-config docs/examples/codex-mcp.toml
```

For source use, first install the exact locked dependencies using the normal project setup. A Node-only portable release explicitly containing this command bundles the worker and its dependency; it does not require Bun or a dependency installation. Use the explicit path to a small sanitized excerpt. In a portable folder that includes the fictional `examples/codex-mcp.toml`, follow its `START-HERE.md` to run the example without the `docs/` prefix. Older packages may not include it.

This explicit command produces one count-only JSON report, `format: "codex-mcp-toml-declaration-inventory"`, version 1. It accepts TOML only. The JSON scan and Copilot portability do **not** automatically detect, accept or convert TOML. The separate explicit browser inventory accepts only selected TOML excerpts. Success means the supported declaration excerpt was parsed and counted, not that Codex will load, authorize or run it.

## Browser workflow (local workbench)

**Availability:** current source; use a portable release only if its notes explicitly include the browser TOML inventory.

Open **Config review**, expand **Codex TOML declaration inventory**, and select **Load fictional TOML example** or choose/paste a deliberately sanitized MCP-only excerpt. Selecting a file only loads the draft; select **Run Codex inventory** to submit it to the local parser. The summary separates declared stdio and HTTP servers; expand **All declaration counts** for the same fixed aggregate fields as the CLI. The raw excerpt is cleared following successful analysis. On failure, the editable draft remains until you clear or replace it; **Clear TOML inventory** also cancels an in-progress request or file read. Downloading the count-only JSON produces the same report format as the CLI, not a generic scan artifact or baseline. It can still contain sensitive aggregate information.

The browser sends the explicitly selected UTF-8 text only to the loopback workbench's `POST /api/codex-config` with `Content-Type: application/toml`. It requires exact permitted Host and Origin, shares the existing single-review admission slot, body deadline and strict byte cap, and uses the same dedicated isolated parser worker with a processing deadline and disconnect cancellation. Existing JSON review routes remain strict JSON-only. Neither browser workflow auto-discovers, reads, resolves or executes native client configuration. No review is sent to a configured endpoint, but the workbench must remain single-user loopback-only; this is not an OS sandbox.

## Supported subset and deliberate exclusions

Use only the top-level `mcp_servers` mapping with ordinary per-server tables or equivalent correctly formed TOML tables. Do not supply your entire personal or project configuration. Any extra root setting, conflicting transport or unreviewed server field fails the check rather than being silently skipped. In particular, the report is not a merged view of personal, administrator, plugin, project, executor or runtime settings.

| Family | Supported declared fields and evidence |
| --- | --- |
| Transport | Exactly one `command` (stdio) or literal absolute HTTP(S) `url` (Streamable HTTP subset). Count separately. No command or endpoint is identified or run. |
| Server flags | Presence and explicit true/false/unspecified counts for `enabled`, `required`; explicit `environment_id`; `startup_readiness`; finite nonnegative `startup_timeout_sec`, `tool_timeout_sec` declaration counts. Disabled servers remain counted; no actual enabled state or default is inferred. |
| Stdio | `args`, `cwd`, `env` and `env_vars` list (plain names or objects with name and optional local/remote source). Count declared entries and source categories only. No executable, working directory, environment variable name, path or value is resolved. |
| HTTP | Explicit `auth` of oauth/chatgpt, `bearer_token_env_var`, `http_headers`, `env_http_headers`, `http_headers_helper` and its declared environment list, `oauth_resource`, `scopes`, simple `oauth` client ID/secret/callback table. Count declarations and overlapping static/environment header names without revealing names or choosing precedence. Helper commands are data only and are never executed. Explicit empty and absent helper environment lists are distinguished because their source-level intent can differ; no clear/inheritance operation is performed. Header helper environment entries require the helper declaration in the excerpt; no inherited configuration is resolved. |
| Tool selection | `enabled_tools` / `disabled_tools` declaration and entry counts, distinguish absent/empty lists, note when both are supplied. Entries do not establish actual tools, permissions, or effective allow/deny resolution. |
| Approval and per-tool settings | Count explicit `default_tools_approval_mode` and documented `tools.<name>.approval_mode`, positive safe integer `tools.<name>.output_token_limit`; per-tool entries are settings declarations, **not tool-catalog evidence**. |

Advanced/enterprise OAuth modes and nested settings, additional server options, root profiles, environment files and policy inheritance are outside this version's deliberately limited subset. Do not remove live policy/approval fields to get a result. Create a separate minimal review-only excerpt and check the source client's current configuration reference independently. The inventory does not enforce transport/authentication combinations, timeouts, helper executable paths, authorization, trust policy, or command behavior beyond its literal-shape checks. No heuristic risk score or converted generic artifact is emitted because doing so could imply misleadingly that Codex-specific declarations and policy had been fully mapped.

The fictional sample reports three servers (two stdio, one HTTP), one explicitly enabled/disabled/unspecified each, one static and one environment header entry, one helper declaration and distinct empty/absent allow/deny lists. The count-only output still may reveal aggregate confidential information; inspect before sharing. Malformed/unsupported inputs return exit 1 with fixed generic CLI error, not parser source snippets. A generated count report exits 0 and cannot serve as a policy gate.

## Parser review and containment

A standard parser is necessary for quoted/dotted keys, arrays, inline tables and escaping. We deliberately reject a handwritten TOML parser and pin **smol-toml 1.9.1**, BSD-3-Clause, no runtime dependencies. The [signed immutable upstream release](https://github.com/squirrelchat/smol-toml/releases/tag/v1.9.1), [package metadata](https://github.com/squirrelchat/smol-toml/blob/v1.9.1/package.json), [parse options/source](https://github.com/squirrelchat/smol-toml/blob/v1.9.1/src/parse.ts) and exact npm registry SHA-512 match the checked-in lock. The package's code and license are bundled with the Node-only worker and covered by the portable integrity manifest/third-party notices.

Known upstream availability advisories were reviewed: [deep inline structures (1.3.1)](https://github.com/advisories/GHSA-pqhp-25j4-6hq9), [comment recursion (1.6.1)](https://github.com/advisories/GHSA-v3rj-xjv7-4jmq), [malformed-document loop (1.7.1)](https://github.com/advisories/GHSA-7w5x-hrqm-74c2) and [quadratic key scan (1.9.0)](https://github.com/advisories/GHSA-r4xh-jqrq-34v2). The selected pin includes those fixes; the production lock audit returned no reported advisories on 1 January 2027. This is not a claim that arbitrary input parsing is risk-free.

Containment is independent of dependency reputation:
- Strict UTF-8 selected-file read at most **65,536 bytes**; no default file discovery or user settings directory search.
- Parser inline depth 16 with unsafe keys rejected (never silently dropped), iterative post-parse walk depth 12, 5,000 nodes, max 100 servers, 200 entries per collection, bounded key and string lengths. Unknown fields, unrepresentable numeric values and unsupported scalar types are refused.
- Dedicated Node worker with a 5-second wall deadline, V8 old/young heap limits and stack limit, empty worker environment, no inherited executable flags, suppressed worker stdout/stderr and fixed error messages. Worker receives the selected excerpt text only. A timeout terminates the owned worker; these are defense-in-depth controls, not a general sandbox for arbitrary code.
- Parser output is never returned; the fixed schema is produced using aggregate arithmetic over reviewed fields. No runtime lookups, path following, interpolation, policy mutation, execution or network calls.

The source and portable tests exercise the actual CLI and package, malformed/unsafe keys, bounds, overlapping header declarations, explicit zero/unspecified distinctions and an inert nonresponding worker terminated by the deadline. Actual HTTP tests verify admission, strict media types, byte limits, timeout and disconnect recovery; real desktop/mobile browser tests compare the exported count-only inventory with the parser result, preserve independent JSON review and observe zero configured-endpoint connections.

**Primary sources:** [Codex MCP configuration documentation](https://developers.openai.com/codex/mcp), [Codex generated configuration schema](https://github.com/openai/codex/blob/main/codex-rs/core/config.schema.json), and [TOML specification](https://toml.io/en/v1.1.0). The field subset is checked against those sources; it is not a universal client compatibility guarantee.
