# MCPscope quickstart

MCPscope is a local workbench for reviewing declared MCP configurations and previously recorded JSON-RPC messages. These three exercises use fictional data only. It does not connect to MCP servers, execute commands, enforce permissions, or prove a system is secure.

## Start locally

From the repository root, with Node.js 24+ and Bun installed:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build
bun start
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317). Keep the terminal open; Ctrl+C stops the server. No account or API key is required. Use the loopback URL (not `localhost`, a LAN address, or a tunnel). If you already have the prebuilt folder described in the [README](../README.md#prebuilt-local-folder-node-only), run `node server.mjs` from that folder instead. If it includes the eleven fictional files under `examples/`, follow its `START-HERE.md` for runnable Node-only offline examples and a static comparison brief; older preview ZIPs may not include those files.

## 1. Review a configuration before changing it

1. In **Configuration review**, select **Load fictional example**, then **Run static review**.
2. Read the findings, their suggested remediation and declared versus inferred capabilities. The example declares `read_email`, `send_message`, and a fictional remote server; a declared credential reference is not evidence that its secret was used.
3. **Pin as baseline**. Paste the smaller fictional configuration below and run a second review:

```json
{"mcpServers":{"example_workspace":{"tools":[{"name":"read_email","scope":"demo mailbox"}]}}}
```

Compare the new and resolved rule fingerprints and priority change. Removing a finding means its static rule no longer matched; it does not prove actual access was removed. Use **Preview redacted report** before selecting **Download reviewed JSON**. The local server never launches a declared command or contacts a declared URL.

### Repeatable CLI review

From the source checkout root, create a new output folder and a reduced fictional configuration from the tracked example. The commands below work in POSIX shells and PowerShell. Choose another folder name if this one already exists.

```sh
node -e "const fs=require('node:fs');fs.mkdirSync('mcpscope-quickstart-output');const config=JSON.parse(fs.readFileSync('docs/examples/config.json','utf8'));config.mcpServers.fictional_helpdesk.tools=config.mcpServers.fictional_helpdesk.tools.filter(tool=>tool.name!=='update_ticket');fs.writeFileSync('mcpscope-quickstart-output/after-config.json',JSON.stringify(config),{flag:'wx'})"
node tools/blastmap.mjs scan docs/examples/config.json --artifact mcpscope-quickstart-output/before.json --out mcpscope-quickstart-output/before.html
node tools/blastmap.mjs scan mcpscope-quickstart-output/after-config.json --artifact mcpscope-quickstart-output/after.json --fail-on high
node tools/blastmap.mjs diff mcpscope-quickstart-output/before.json mcpscope-quickstart-output/after.json
node tools/blastmap.mjs report mcpscope-quickstart-output/after.json mcpscope-quickstart-output/after.html
```

The original report should have priority 15/100; the reduced example should have priority 0/100, with no high finding. Diff shows a removed fingerprint and a priority change of -15. Run this final threshold example separately; exit 2 is expected, not an installation failure:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --fail-on high
```

This is a static heuristic, not permission verification. Exit 1 means invalid input or an operation failure; with `--fail-on`, exit 3 means no threshold match was found but coverage is truncated. Output paths must not already exist. Incompatible report/rules versions cannot be compared.

Optional native Codex workflow: open **Config review**, expand **Codex TOML declaration inventory**, select **Load fictional TOML example**, then **Run Codex inventory**. Inspect the fixed counts and download the count-only JSON if useful. Only a deliberately sanitized MCP-only excerpt (64 KiB) is supported; the inventory is separate from the JSON scan and its priority/baselines. See the [native Codex guide](codex-config.md).

## 2. Inspect recorded traffic and compare it with declarations

1. In Configuration review, reload and review its original fictional example.
2. Select **Import capture**, then **Load fictional example** and **Import capture** in the dialog.
3. Open **Traffic**. The built-in recording shows a matched tools/list exchange, a `read_email` call with a recorded 40 ms duration, and an unresolved `unexpected_lookup` call. Inspect the request/result details; the absence of a response is not a successful call.
4. Open **Tools** to inspect retained input/output schemas and validation results. In **Metrics**, compare matched versus unresolved outcomes, durations only where recorded timestamps exist, and retained JSON sizes (not network or billing measurements).
5. Return to **Config review** and inspect **Cross-check imported capture**: `read_email` matches a declaration; `unexpected_lookup` does not. This is exact-name comparison, not identity or authorization verification.
6. In Traffic choose **Preview export** and review every field before **Download redacted JSON**.

The importer accepts supported JSON-RPC objects/arrays, recorded JSONL, tools/list responses and tool arrays; it does not capture live traffic or replay requests.

## 3. Review a tool schema change

After exercise 2, go to **Tools**, select **Pin snapshot**, and keep that snapshot as the before version. Import a second capture, name it “Changed fictional surface,” and paste the following synthetic tool list in the dialog:

```json
{
  "tools": [
    {
      "name": "read_email",
      "description": "Read fictional email metadata",
      "inputSchema": {
        "type": "object",
        "properties": { "query": { "type": "string" } },
        "required": ["query"]
      },
      "outputSchema": {
        "type": "object",
        "properties": { "count": { "type": "integer" } },
        "required": ["count"]
      }
    }
  ]
}
```

Select **Import capture**, return to **Tools**, and **Pin snapshot** again. In **Diff**, select the original snapshot as before and the new snapshot as after. Review the new required `query` field and removed `unexpected_lookup` tool. Potentially breaking changes are review indicators, not a formal compatibility result; verify actual client behavior separately.

## Troubleshooting and privacy

- If the default port is busy, choose another free local port: `PORT=4318 bun start` (POSIX shell) or `$env:PORT='4318'; bun start` (PowerShell). Open the exact printed IP and port.
- If the page reports missing assets, run `bun run build` from the checkout. If using a prebuilt folder, re-extract a complete verified package rather than editing its bundles.
- Invalid config: check strict JSON, an MCP object such as `mcpServers` containing server objects, and the 200 KB cap. Invalid capture: check JSON/JSONL formatting and the 1 MiB / 1,000-message cap. A busy review may return HTTP 429; wait until it finishes and retry. Keep input within the limits in the [README](../README.md#limits-and-trust-boundary).
- Unresolved or ambiguous IDs need better source recording evidence. Missing duration means no usable timestamp pair; schema checks inspect the retained masked payload and may differ from the original.
- Automatic redaction recognizes only certain names and patterns. Arbitrary secrets, scope labels and personal details can remain. Use fictional or authorized, sanitized inputs and review the actual exported payload before sharing.
- Tab data lasts until cleared or reloaded; downloads remain on disk. **Clear configuration review**, **Clear TOML inventory** and **Settings → Clear capture workspace** clear their respective application state, not secure memory or downloaded files.
- This is single-user loopback software, not an authenticated hosted service. The worker's CPU/time/memory limits are not an OS sandbox. Never expose the server through a public interface or reverse proxy.

For verification and the exact package commands, see [Development and verification](../README.md#development-and-verification).
