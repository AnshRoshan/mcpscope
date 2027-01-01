# Count-only capture handoff

From Traffic, choose **Preview export** for the selected capture, then **Preview count-only HTML**. Review the full text before downloading the fixed-name HTML. The existing redacted JSON download remains available. The preview and download summarize all retained frame rows for that capture, not only traffic-filter matches.

This separate module renders a self-contained printable HTML brief for one already validated imported capture. It does **not** read files or contact servers; it does not replace the full redacted diagnostic export or the CLI's machine-readable summary. Do not expose it as a route receiving unvalidated input.

```ts
import {renderCaptureHandoff,captureHandoffFilename} from './lib/capture-handoff';

// capture is the existing validated capture object for the selected capture.
// selectedRows includes EVERY retained stored frame for that capture, not filtered/visible traffic.
const html = renderCaptureHandoff(capture, selectedRows.map(row => row.data));
// Preview the exact HTML before offering the explicit download.
// Create a Blob([html], {type:'text/html;charset=utf-8'}) with filename captureHandoffFilename.
// Open the downloaded HTML directly in a browser and select Print / Save as PDF.
```

For the UI, distinguish **Count-only handoff (HTML)** from the existing **Redacted diagnostic capture (JSON)**. Do not display or silently fabricate a handoff for saved tool surfaces, config baselines or unrelated captures. Handle projection errors with its fixed message and keep the original capture unchanged.

The report describes exact retained-row counts for this capture only. Requests exclude notifications, matched counts include protocol success, RPC error and tool error, and timing coverage counts only matched rows with finite nonnegative elapsed time. When the worker supplied explicit bounded request-input verdicts, the report separately counts valid, invalid and skipped reviews and identifies retained tool calls with no reported verdict. If no verdict is attributable, it says **not reported** instead of displaying verdict zeros. A partial frame list counts only the explicit verdicts for retained calls. A valid request-input verdict is about eligible, retained argument evidence and does not imply valid output, successful execution, permission or remediation.

Older portable previews may omit the request-input breakdown. Use current source or a portable release whose notes explicitly include this enhancement.

Notes are counts from the imported scope's inspection, not deduplicated failures. The report doesn't claim output conformance, successful tool execution, severity, permission, remediation or complete session/catalog evidence.

No source-derived strings are interpolated, including names, timestamps, durations, identifiers, tool or server aliases, filenames, schema text, frame data, issue text or recorded messages. This is not a promise of anonymization: even counts and your file-sharing channel can reveal sensitive business activity. Inspect the HTML and any PDF before distribution.
