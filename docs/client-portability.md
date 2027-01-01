# Can I reuse this configuration in another client?

**Availability:** current source and the v0.1.0-preview.6 portable ZIP (earlier preview.5 does not include this workflow).

A standard MCP protocol does not imply a standard client settings file. A server definition that works in an editor can stop prompting for input or stop enforcing a sandbox when moved. Before changing a configuration, run the offline field-level preflight against the **common portable Copilot JSON** shape:

```sh
node tools/blastmap.mjs portability docs/examples/editor-portability.json
```

In the browser, open Configuration review, paste or choose the same small sanitized JSON, and select **Check Copilot portability**. It runs the same pure check directly in your tab; no review endpoint is called. The draft remains editable for a follow-up static review, while the separate result retains only count-based guidance. Editing/replacing the draft resets that result, and Clear configuration review removes both. A successful static review clears the raw draft; its independently requested portability result can remain visible.

The fictional example contains two servers. Its report asks you to review the root mapping, editor inputs, environment-reference syntax, workspace substitution, an environment file, sandbox configuration and nested OAuth. It never prints the two server names or any paths, arguments, URLs, header names/values, variable names/defaults or tool names. Counts for a server-level item count distinct server entries, not occurrences; file-level items carry no server count.

## Compare two independently checked drafts (current source)

The editor and portable Copilot harness handle prompts, environment expressions, development mode and sandbox configuration differently. The [official forwarding and migration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration#_editor-forwarding-to-copilot) explains why copying or forwarding a definition is not the same as migrating it. A reviewer may want to compare documented shape hints before and after preparing an independent candidate, without retaining either raw file.

1. Open **Configuration review**, choose or paste the fictional [editor example](examples/editor-portability.json), run **Check Copilot portability**, then **Pin current preflight as before**.
2. Replace the editable draft with the fictional [after example](examples/portability-after.json), run **Check Copilot portability** again, then **Use current preflight as after**. The after example is separate synthetic data, not an automatic conversion; never remove your actual policy or credential-handling settings just to clear hints.
3. Inspect file-level presence separately from server-level counts and their denominators. The example yields eight listed hint groups for two before declarations, and one listed hint for three after declarations. The workspace-expression count remains one in each; the same count is not evidence the same server was retained.
4. Download the count-only comparison if useful. It contains the fixed target/version, before/after mappings and server totals, all known file-level booleans, all known per-server counts and arithmetic deltas, including zero matches on both sides. Review the aggregate information before sharing.

The comparison retains only the allowlisted count projection and an in-tab selection number for each pin; the JSON draft remains editable separately. Both preflights use the existing 200,000-byte and 100-server limits and run entirely in the browser; no requests, config conversion, file/credential discovery, identity matching, policy enforcement, or comparison of native TOML is involved. Replacing a before selection clears its after selection; editing a draft does not relabel already pinned counts. **Clear portability comparison** clears its pins, and **Clear configuration review** clears both the preflight and comparison. No import of saved comparison files is offered. The source example pair can be copied from this guide even when a named portable release bundles a different set of fictional fixtures.

A smaller count or a missing hint is **not** evidence of remediation, valid authentication, runtime compatibility or a better configuration. Per-server hint categories overlap and their denominators may differ; a file-level hint is a boolean, not a server count. Configuration scores, static findings and saved risk baselines are independent. Tests use the exact source example pair and actual browser download, including zero configured-endpoint connections.

## Interpreting results

- **review-needed:** at least one listed difference, unknown field or unavailable assumption needs review. This is guidance, not proof the destination rejects the file.
- **no-listed-differences:** no implemented check matched. It does **not** validate credentials, JSON Schema compliance, path/transport support, authorization, tool availability, or whether the client can start the server.
- Both valid reports exit **0**. Unsupported input, malformed JSON, invalid UTF-8 or limits exit **1** without echoing user content. No network service, dependency installation, automatic conversion or severity score.
- Accepted: deliberately selected strict JSON with exactly one standalone `servers` or `mcpServers` object; at most 200,000 UTF-8 bytes and 100 servers. Dotted/nested settings are supported by the separate static scanner but intentionally **not** accepted here. Extract a small fictional or independently sanitized config; don't submit entire personal settings.
- Only declared field shapes and flat substitution tokens are examined. Unknown fields and ambiguous interpolation syntax need human review. Shell expressions, runtime/IDE settings, prompts, files mentioned in configuration, credentials and environment variables are never read or evaluated. Ordinary static scan findings and scores are unchanged.

## Why the source client is not guessed

The [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) separates editor-managed `servers` from portable Copilot `mcpServers`. The two differ in input prompts, environment syntax, environment files, development/sandbox settings and nested authentication configuration. Specific target interfaces can still differ even within portable Copilot.

[Claude Desktop's local-server example](https://modelcontextprotocol.io/docs/develop/connect-local-servers) and [Cursor's MCP documentation](https://cursor.com/docs/context/mcp) also use `mcpServers`. Cursor documents client-specific interpolation while Claude's example uses command arguments under the same wrapper. A matching wrapper alone cannot identify the client. The [Codex MCP configuration](https://developers.openai.com/codex/mcp) uses TOML tables; this Copilot preflight does not parse TOML or claim to migrate any client. Native Codex excerpts use the explicit [count-only Codex inventory](codex-config.md).

Never remove a sandbox setting or paste a credential into a file just to clear a hint. Verify the target's actual policies and use an independently approved test procedure.

## Checked compatibility matrix

The [synthetic matrix](examples/portability-matrix.json) is a set of test cases, **not a client configuration to import**. Run:

```sh
node --test tests/client-portability.test.mjs
```

Cases verify exact ordered hint codes for the shared adapter and actual CLI. They are conservative review signals against the portable VS Code/Copilot common field subset, not execution acceptance tests for installed clients. This matrix was checked against the official documentation on 1 January 2027.

| Declaration | Preflight evidence |
| --- | --- |
| Common portable stdio fields; braced environment name/default in command, args, env | No environment resolution. No hint when no implemented difference matches. |
| Common HTTP/SSE fields; HTTP(S) URL; string-valued header map; flat client ID | Check literal endpoint and header shape only. No DNS, authentication or server contact. |
| Editor server mapping; root prompt/input and sandbox sections | File-level presence indicators; prompt types, IDs, commands, values and rule objects are not evaluated. A malformed input definition still needs review, not migration. |
| Editor environment references; input expressions; recognized contextual variables | Separate count-only groups. Recognized contextual names can overlap portable environment-variable names, so their intended meaning is uncertain. |
| Scoped workspace, configuration and command expressions; malformed/nested interpolation | Context or unexamined-binding hints. No access to active files, workspaces, settings, command execution, defaults or environment state. |
| Bare-dollar tokens, substitutions in endpoint/cwd/OAuth ID | Syntax or field support needs review; target-specific runtime surfaces differ. Bare text may be intentional literal content. |
| Literal non-HTTP(S)/invalid endpoint; Unix socket or named pipe | Shape or socket-specific hint. Never claim effective transport support or test a connection. |
| Missing/unknown transport; crossed stdio/HTTP field families | Explicit hints for the documented common subset; no inferred transport. Repository-level Copilot and other client runtimes may use other valid discriminators. |
| Nested auth; malformed or misplaced flat client ID | Shape/placement hint only; never authenticates, obtains or tests credentials. |
| Literal HTTP header invalid name, control character or case-insensitive repeated names | One ambiguous-header hint per server, without revealing any header name/value. |
| Empty, name-padded, duplicate or mixed wildcard/named selectors; catalog objects | Review selector intent, not authorization or actual tools. |
| Unknown root/server fields | Conservative presence hints rather than silently assuming portable support. |

**Sources:** [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) (common portable fields, input/environment handling, editor-only features); [VS Code variables reference](https://code.visualstudio.com/docs/reference/variables-reference) (contextual and scoped tokens); [GitHub Copilot repository configuration](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/configure-mcp-servers) (repository-specific variants and selection); [RFC 9110 §5](https://www.rfc-editor.org/rfc/rfc9110.html#section-5) (literal HTTP field names and values). These references describe several distinct runtime/configuration surfaces. This preflight deliberately does not claim all fields from a separate surface are accepted or rejected by a specific client.

Exact repeated JSON keys are collapsed by the standard JSON parser before this adapter can inspect them; it cannot attest to duplicate source keys. Case-insensitive header-name ambiguity is checked when both differently cased keys survive parsing. No programmatic file or client discovery, environment substitution, policy conversion, or credential inspection is performed.
