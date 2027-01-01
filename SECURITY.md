# Security policy

MCPscope is a pre-release passive review workbench for a trusted single-user loopback environment. It is not an authorization system, secure execution sandbox, or hosted multi-user service.

## Reporting a vulnerability

Use the repository's [Security tab](https://github.com/AnshRoshan/mcpscope/security) and select **Report a vulnerability**. GitHub private vulnerability reporting is enabled. Please coordinate disclosure privately; do not post sensitive vulnerability details in public issues.

Include the affected preview version or commit, your operating system and runtime, a minimal fictional reproduction, observed behavior and impact. Do not include real secrets, raw private configuration or captures, personal records, or unreviewed exports. Test only your own authorized local synthetic environment.

## Scope and support

The project is in preview. Use the most recent published preview, and check release notes for known limitations. No response-time guarantee, production support or security certification is claimed.

Report implementation issues affecting the documented local input, redaction, output, or processing boundaries. Static findings are heuristic indicators; a missing rule match is not evidence of safety. Automatic masking is incomplete. Never expose the loopback workbench over a public listener, tunnel or reverse proxy.

See the [README trust boundary](README.md#limits-and-trust-boundary), the [local security and verification model](docs/local-security-model.md), and [GitHub's private reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately).
