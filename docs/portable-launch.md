# Start and check a portable package

**Availability:** source builds of the portable package and later published ZIPs explicitly containing `launch.mjs`. It is not included in preview.6; that ZIP continues to use `node server.mjs`.

You still need Node.js 24 or newer already installed. Download only the intended MCPscope portable ZIP from a trusted release source, extract it into a new folder, and optionally run `node verify-package.mjs` there before adding input files. The included manifest verifies file integrity, not authenticity.

In the extracted folder:

```sh
node launch.mjs --check
node launch.mjs
```

The first command checks Node, required package runtime files and momentary availability of the chosen loopback port. Current-source packages also display the fixed provenance report described below. It does not run the workbench or verify file hashes. The second starts the bundled workbench in the foreground on **127.0.0.1** only. Open the printed URL yourself. Leave the terminal open; press Ctrl+C to stop. A direct `node server.mjs` invocation remains available.

If the default port 4317 is occupied, choose an unused one instead of stopping another program:

```sh
node launch.mjs --check --port 4318
node launch.mjs --port 4318
```

The explicit port overrides the optional `PORT` environment variable. A preflight result is a momentary check, not a reservation. If a port changes status before launch, the launcher reports a friendly failure. No administrator privileges, PATH changes, install steps, remapping or external network access are required. The launcher does not open browser windows, install packages, run configured MCP commands, create a background process, or preserve application state after you close the workbench.

You can also invoke the extracted `launch.mjs` by its absolute path from another terminal directory; runtime files are resolved relative to the launcher, not searched in the working directory. Use independently sanitized, authorized input only. Read the portable package's START-HERE file for other offline CLI commands.


## Identify which source was packaged

Current-source packages include a small `PACKAGE-PROVENANCE.json` referenced by `START-HERE.md` and `FILES.sha256.json`. Older published ZIPs may not include this file. The launcher check reads only its bounded, recognized fields and reports them without printing branch names, paths or environment variables.

- A normal local package (including a source build inside a CI test) marks `buildKind: "local"`, `sourceCommit: null`, and `sourceGate: "not-asserted"`. A source revision and a passed hosted gate are not assumed from the local environment.
- The final hosted preview packaging step runs after source verification. It supplies the explicit GitHub commit, checks that it matches the CI commit and the exact clean checkout, and writes `buildKind: "hosted-preview"`, the 40-character commit as `sourceCommit`, and `sourceGate: "reported-passed"`. The re-extracted ZIP is then checked against the dispatched commit and exercised with its synthetic fixtures. The report does not embed platform-wide test status, package digest, release tag, or a claim of successful ZIP verification before the ZIP exists.

The JSON's fixed schema is `mcpscope.package-provenance/1`; it also contains the package version. These are **reported build metadata**, not an authenticated statement, signature, attestation or independent proof that tests ran. Anyone with access to a folder can modify metadata and recompute an unsigned manifest. The optional integrity verifier checks the packaged file bytes against that manifest; launch readiness does not check those hashes. Compare the reported exact source commit and external ZIP SHA-256 against the trusted release notes before use.
