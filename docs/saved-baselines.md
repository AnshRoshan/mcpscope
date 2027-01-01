# Compare a saved configuration review

Use a saved baseline to compare static review findings across local review sessions. This compares the supplied report's rule fingerprints, not live permissions, server identity, or observed tool calls.

## Two fictional reviews

1. Open **Config review** in the local workspace ([quickstart](quickstart.md)). Choose the downloadable [fictional helpdesk config](examples/config.json), then **Run static review**. Expect one high *injection-write* finding and priority 15/100.
2. Select **Pin as baseline** for a comparison within the current tab. To keep the report for a later session, select **Preview redacted report**, inspect the exact JSON, and select **Download reviewed JSON**. Save the downloaded mcpscope-static-review.json somewhere you control. Do not use a raw configuration or a traffic-capture export as an imported baseline.
3. Reload the page. In **Saved comparison baseline**, select **Load saved baseline** and choose the downloaded report. The baseline shows one rule fingerprint and priority 15/100. You can load the baseline before running the next review.
4. Return to the fictional configuration. Remove just the update_ticket object from its tools array, leaving the read_ticket declaration:

~~~json
{
  "mcpServers": {
    "fictional_helpdesk": {
      "tools": [
        {"name":"read_ticket","scope":"fictional ticket metadata"}
      ]
    }
  }
}
~~~

5. Run static review again. **Configuration drift since baseline** should show zero new rule fingerprints, one resolved rule fingerprint, and a priority change of -15 (current priority 0/100). The scanner no longer identifies that fictional read-to-write path. This is not proof that a real deployment is safe or a permission was removed.

## What is retained

The local worker validates a saved UTF-8 JSON report of up to 1 MiB. It requires compatible schema and rules versions. The baseline state retains exactly schemaVersion, rulesVersion, score, fingerprints (an array of supplied finding fingerprints), and truncated (the coverage truncation flag). The imported report body, original filename, server labels, free-text findings, triples, and resource values are not retained as baseline state or included in the next review export.

Scanner rules 1.0.1 mask URLs with recognized credential query keys in retained labels/scopes. This can change fingerprints even when the configuration is unchanged. A 1.0.0 report remains an historical artifact; re-review an independently sanitized configuration with the current scanner rather than comparing it to a new report. Current baseline import and mixed-version CLI comparisons refuse incompatible rules versions. The artifact schema and package versions are independent.

The file itself may contain sensitive information despite masking. Review it before storing or sharing. Shape and version checks do not authenticate a report or prove that its fingerprints are genuine. If baseline or current coverage is truncated, the comparison is incomplete. See [report interpretation](report-interpretation.md).

An invalid or incompatible report is refused; an existing baseline is retained. If review versions differ, rerun the original sanitized fictional input under the current rules, export it, and load that new report, rather than editing version fields to bypass validation.

Baselines and current reviews are held in tab memory, not persisted by MCPscope. Refreshing or closing the tab clears them. **Clear baseline** discards the comparison baseline; **Clear configuration review** clears both the current review and the baseline. Keep authorized reviewed JSON files yourself when you want to compare again later.
