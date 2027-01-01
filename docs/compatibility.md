# Input compatibility

This page describes current source behavior; released [v0.1.0-preview.3](https://github.com/AnshRoshan/mcpscope/releases/tag/v0.1.0-preview.3) includes portable filter metadata but not the new recorder adapter. MCPscope reviews explicitly chosen data locally; it does not discover client installations, launch MCP servers, resolve credentials, test authorization or enforce client policy.

**Use fictional or independently sanitized, authorized inputs only.** Create a small review fixture rather than copying an entire client configuration or a raw recording. Never reveal credentials, personal records, private paths or internal hostnames. Automatic masking is incomplete, and exported reports must be reviewed before sharing.

## Configuration review

Provide strict JSON (no comments or trailing commas) with exactly one server mapping. Supported container shapes are:

| JSON shape | What preview.2 does |
| --- | --- |
| `{"mcpServers": {...}}` | Reviews the explicit server declarations. |
| `{"servers": {...}}` | Reviews the explicit server declarations, including the basic VS Code editor-managed shape. |
| `{"mcp.servers": {...}}` | Accepts the literal dotted property. |
| `{"mcp":{"servers":{...}}}` | Accepts the nested settings-style mapping. |

Each map value must be a server object. Multiple competing containers, malformed entries, bare top-level server maps, and native TOML/YAML are not accepted by the generic JSON scanner. The scanner examines declarative command/package hints, URL hostnames, environment reference names and supplied tool metadata. It does not evaluate client-specific settings, environment substitutions, input prompts, OAuth, headers, sandbox rules or effective permissions. A syntactically accepted URL is not evidence of an operational MCP connection.

For example, this small MCPscope-only review fixture is accepted:

```json
{
  "servers": {
    "fictional": {
      "tools": [{"name": "read_ticket", "scope": "fictional ticket metadata"}]
    }
  }
}
```

Here `tools` is an array of declaration objects with explicit names. It is not a client's tool allowlist. An omitted or empty declaration array leaves capability unknown; absence of metadata is not absence of access.

## Client formats and selection metadata

- **VS Code editor-managed JSON:** the official [MCP configuration reference](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/reference/mcp-configuration.md) distinguishes the `servers` format used by editor-managed configuration from the portable Copilot format. MCPscope can review sanitized basic declarations in the supported JSON shapes above; that is not full compatibility with editor settings or forwarding.
- **Portable VS Code/Copilot and GitHub Copilot repository JSON:** native portable configuration uses `mcpServers`, and [Copilot repository configuration](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/configure-mcp-servers#writing-a-json-configuration-for-mcp-servers) uses string arrays such as `"tools": ["read_ticket"]` for tool selection, or `["*"]` for all tools. These strings are selection metadata, not observed tool definitions, schemas, read-only annotations or proof of authorization. **Current source:** a nonempty array of distinct string selections inside the root mcpServers mapping is accepted as aggregate wildcard or named selection counts, not declared capabilities; raw selection names are omitted. The behavior was verified in the CLI, local worker and browser export. Preview.2 still rejects such arrays. An empty array is not interpreted as a verified denial of capabilities. Do not replace a name selection with a guessed tool definition to make a review pass.
- **Native Codex TOML:** the [official Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) describes the `config.toml` format with `[mcp_servers.<server-name>]` tables. Use the separate [Codex TOML declaration inventory](codex-config.md) for a small sanitized MCP-only excerpt. It emits aggregate native declaration counts, not a generic scan or effective policy verdict. The browser exposes this as an explicit separate count-only inventory; the generic JSON scanner and portability check remain JSON-only. Never supply the full native client configuration.

Other client formats may use a similar JSON mapping, but no universal client compatibility is claimed. Configuration review limits are in the [README](../README.md#limits-and-trust-boundary).

### Portable Copilot preflight

Use the [offline client portability check](client-portability.md) before reusing sanitized editor JSON in portable Copilot. It reports count-only field mismatches, not migrated settings or proof of compatibility.

For CI pipelines, see [count-only scan automation](cli-automation.md) for fixed JSON output and gate interpretation.

## Recorded capture compatibility

The browser import supports generic JSON-RPC 2.0 objects, arrays and newline-delimited JSON (JSONL), a tools/list response, an object containing a tools array, or an array of tool definitions. Recorded messages may be wrapped as `message` or `payload` with a top-level `timestamp` string. A tools-only surface does not contain call timings. Explicitly observed empty catalogs are valid surface evidence in current source, distinct from traffic without a catalog; paginated empty evidence remains incomplete. Inputs are bounded to 1 MiB and 1,000 messages (or JSONL lines).

**Historical generic batch recordings (current source):** explicit homogeneous JSON-RPC 2.0 request or response batch arrays can appear inside JSON/JSONL records, including `message` or `payload` wrappers. The total expanded record count remains bounded to 1,000; nested, mixed request/response or otherwise ambiguous batch shapes are rejected. Retained arrays are historical observations only: their member order is not evidence of execution order or a negotiated MCP version. Catalog-boundary and duplicate-ID uncertainty is preserved. MCP revision [2025-03-26](https://modelcontextprotocol.io/specification/2025-03-26/basic/index) permitted batching, and the [2025-06-18 changelog](https://modelcontextprotocol.io/specification/2025-06-18/changelog) removed that support. See also the [JSON-RPC 2.0 batch specification](https://www.jsonrpc.org/specification#batch). The explicit MCPorter format remains strict per-envelope NDJSON, not a batch or current-protocol capability inference. Try the [fictional historical batch walkthrough](legacy-batch-import.md).

- This is analysis of supplied records, not a live capture/replay integration. Timing requires usable timestamps for both request and response; missing or contradictory evidence remains missing.
- Request IDs are typed, but preview.2 does not partition correlation by recorded server, session or direction. Mixed recordings with overlapping IDs can be ambiguous or misleading. Use one known recording boundary and do not merge unrelated traces. Partial/paginated tool surfaces do not establish a complete catalog.
- [MCPorter's record/replay documentation](https://github.com/openclaw/mcporter/blob/main/docs/record-replay.md#file-format) specifies NDJSON envelopes with `_meta.dir`, `_meta.server` and `_meta.ts`, including lifecycle entries. Preview.2 does not interpret these metadata fields or scope correlation by server/direction; even if raw RPC lines parse, their timing and ownership may be incomplete. **Current source:** an explicit MCPorter import mode partitions validated sanitized NDJSON by recorded server and initiating direction, preserves observed timestamps and unknown session continuity, and never executes or replays anything. See [MCPorter import](mcporter-import.md) for the supported subset, real fictional test fixture and caveats. Never import raw MCPorter recordings; its documentation warns that they may contain credentials or private content.

For a safe first exercise, use the built-in fictional examples in the [quickstart](quickstart.md). For score, coverage and metric semantics, see [report interpretation](report-interpretation.md).
