# Capture workspace capacity and retention

In the local app, open **Settings → Capture workspace retention** to see exact occupied and remaining capture and snapshot slots, retained frame rows, and serialized workspace bytes.

- At most **10 captures** and **50 snapshots**. Pinning an observed surface and loading a saved surface both consume snapshot slots. One explicit MCPorter import may consume several capture slots; a failed multi-scope import does not add partial captures.
- The shared **8 MiB (8,388,608-byte)** capacity limit uses the UTF-8 length of JSON serialization of the retained captures, frame rows, and snapshots, including their metadata and the empty workspace structure. The panel and actual admission check share that same calculation. It is not JavaScript heap usage, raw file size, network traffic, or total browser storage. A new import must satisfy all applicable input, output, structure and workspace limits; a remaining slot alone cannot guarantee admission.
- Individual capture inputs are limited to **1 MiB and 1,000 messages**; individual saved capture surface files are limited to 1 MiB. A saved surface is not a capture or an imported frame row. The Settings counts do not include configuration or TOML reviews, or any user-downloaded files.
- Clear capture workspace removes the retained captures, frame rows and snapshots from the current tab, including independent loaded surfaces. A confirmation is required. Configuration review and TOML inventory are separate and have their own clear controls. Reloading or closing the tab discards in-app state. This is not secure erasure, and does not delete files downloaded to disk or data in another tab.
- Capture export remains available only from a selected capture in Traffic. Empty or snapshot-only workspaces do not offer it. Review the actual JSON or count-only HTML preview before distributing it: pattern-based masking is incomplete and counts may still be confidential.

These indicators describe the current local-app source; consult the notes of a published preview to check whether that release includes them.
