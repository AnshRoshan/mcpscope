# Compare a saved capture's tool surface

**Verified in the integrated candidate; not a claim about earlier releases.** Traffic export produces capture-1 JSON. The saved-surface loader imports only an independent tool-surface snapshot into Diff, not a replay or a restored capture.

## Try the fictional comparison

1. For a local capture whose tool catalog was observed, open **Traffic → Preview export**. Review the redacted JSON and **Download redacted JSON**. Alternatively use the [fictional observed export](examples/saved-surfaces/observed.json).
2. Open **Diff** and choose **Load saved capture surface**. Select the capture-1 JSON file (at most 1 MiB). This creates a supplied-artifact snapshot, not populate Traffic or Metrics. Keep the downloaded source file separately if you wish to reuse it later.
3. Load the [fictional paged-empty export](examples/saved-surfaces/paged-empty.json) as a second snapshot. Select the observed snapshot as before and the paged-empty snapshot as after. The missing read_note definition is an **unconfirmed removal**, not a proven removal or breaking change.
4. Try the [fictional absent-catalog export](examples/saved-surfaces/absent.json). The saved-surface loader rejects it, leaving the existing snapshots intact. An empty list with a pagination marker is not equivalent to never observing a tool catalog.

| Supplied example | surfaceObserved | surfaceCoverage | Retained tools | Verified endpoint admission |
|---|---|---|---:|---|
| observed.json | true | observed | 1 | Accept (HTTP 200) |
| paged-empty.json | true | pagination-observed | 0 | Accept (HTTP 200); incomplete surface evidence |
| absent.json | false | unknown | 0 | Reject (HTTP 400); no catalog |

These files describe fictional traffic only, with no real server, endpoint, credentials, tool execution or live capture. Each is an actual browser export of one fictional retained request/response pair with frameCoverage of all-retained. That tells you about retained frames, not catalog completeness. The real Chromium import through the loopback saved-surface endpoint accepted the first two with the exact projection below and rejected the absent-catalog export, preserving the current comparison. The synthetic cursor stays in the original paged artifact but is absent from the returned projection.

For headless count-only comparison of two supplied artifacts, see the [offline saved-surface comparison CLI](offline-surface-compare.md), in source or a portable package explicitly including that command.

## Evidence and privacy boundary

The verified loopback endpoint recognizes mcpscope/capture-1, validates a supplied artifact and returns only its snapshot projection: kind, origin (supplied-artifact), name, createdAt, surface (tool definitions), surfaceObserved, surfaceCoverage, frameCoverage, frameCount, retainedFrameCount, and optional provenance. Original frames, metrics, inspection, result issues and arbitrary extra fields are not returned in this projection; the UI retains only that projection as an independent snapshot. Contradictory metadata or an absent tool catalog is rejected, not interpreted as an empty observed surface.

The saved file is **user-supplied evidence**. Format validation and automatic masking are not authentication, proof of actual dispatch or proof of permissions. Whole-tool additions and removals involving saved evidence remain unconfirmed. A supplied MCPorter server alias is local to its original recording and cannot establish identity across imports; initiator and unknown session continuity remain context, not authorization. Review schema changes as observations, not compatibility guarantees.

A saved capture may contain sensitive data even after masking. Review before importing or sharing, retain authorized originals outside the workspace, and do not import real secrets. Saved surfaces are ephemeral: refresh clears them, and **Settings → Clear capture workspace** clears a saved-only workspace. Traffic and Metrics stay empty when only saved surfaces are loaded, and capture export is unavailable without a live workspace capture. See [report interpretation](report-interpretation.md) for the related static and captured evidence limits.
