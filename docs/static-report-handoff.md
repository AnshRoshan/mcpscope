# Hand off a local configuration review

Generate a standalone HTML report and its reusable JSON evidence from a **sanitized** input. From the repository root, start with the fictional example and choose two new output filenames:

```sh
node tools/blastmap.mjs scan docs/examples/config.json --artifact demo-review.json --out demo-review.html
```

Open the HTML file directly in a browser. No server, sign-in, network, JavaScript or external fonts are needed.

1. Read **Review priority** and the coverage text first. The score is a capped sum of heuristic weights. Check whether findings were truncated; severity counts describe the retained findings only. The optional HTTP summary counts configuration hints such as declared headers, OAuth-related settings or OIDC requests; neither header values nor OAuth client identifiers are retained, and actual credentials and permissions were not checked.
2. In **Severity index**, jump to any nonempty group. Empty groups have zero counts but no misleading links. Findings appear from critical to low, then by fingerprint within each group. The JSON artifact and its comparison behavior do not change.
3. Use Tab and Enter to navigate. Each fingerprint links to its finding *inside the same HTML*. When coordinating a review, send the artifact separately and quote the fingerprint; a `file://` path on your computer won't open for someone else.
4. Use your browser's **Print** or **Save as PDF** for a light, ink-friendly handoff. The printed report repeats the exact score calculation even if it was collapsed on screen and retains limitations and sharing warnings. Your browser controls paper size, headers, footers, and local file paths it may print.
5. **Inspect before sending.** Text is escaped for display, not guaranteed anonymous. Tool/resource names, labels and user-supplied text can identify a project. Share only with the intended people; a new or missing fingerprint is not proof of exploitability, remediation or authorization.

To regenerate the same HTML from this version's saved JSON with this same renderer version, choose a **fresh** output path:

```sh
node tools/blastmap.mjs report demo-review.json demo-review-copy.html
```

The portable ZIP ships the CLI but not the repository's fictional example file. Supply your own sanitized JSON path when using the ZIP. No overwrites are performed.
