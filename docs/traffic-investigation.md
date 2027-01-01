# Investigate recorded traffic

Import a **sanitized fictional recording** and open **Traffic**. The table starts in recorded request order. Search matches only the retained method, tool/target, protocol status and displayed RPC id; it does not search inside request or response bodies. Existing search terms such as `method:tools/call tool:read` are case-insensitive substrings.

Open **Filters and order** for exact status or case-sensitive tool/target matching. For example, choose **error** to see protocol errors without also matching **tool error**. The **Masked name (identity unknown)** choice collects rows with redaction markers; it does not identify a single original tool. Filters combine with search. Counts refer only to retained frames in the selected capture, not every event at the source.

To find slow calls, choose **At least a duration**, set the minimum in milliseconds and choose **Slowest first**. The threshold includes equal durations. An observed zero is not a missing measurement: **Duration unavailable** shows only rows without usable timing. When sorting, missing values come last and ties follow the recorded order. Missing timestamps, unresolved calls and incomplete captures do not establish zero latency or a service-level breach.

Use Tab and Enter to open a matching row and Escape to return. **Reset traffic view** restores the original search, filters and order. Switching captures starts a fresh view. **Preview export** always shows the whole retained capture in its original recorded order, even when no rows match. No filter, sort, or row inspection triggers a new capture, contacts an MCP server, or replays a request.
