// Fictional recorded inputs only. The real local review worker computes all outcomes.
// Keep this byte-equivalent (apart from line endings/trailing whitespace) to
// docs/examples/incident-inventory/recorded-incident.ndjson; the browser acceptance enforces parity.
export const inventoryTutorialName='Fictional inventory incident';
export const inventoryTutorialCapture=String.raw`{"timestamp":"2027-01-01T00:00:00.000Z","message":{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"read_inventory_file","arguments":{"sku":"DEMO-42","access_token":"FICTIONAL_REDACTION_TUTORIAL_ONLY"}}}}
{"timestamp":"2027-01-01T00:00:00.015Z","message":{"jsonrpc":"2.0","id":11,"result":{"structuredContent":{"available":3}}}}
{"timestamp":"2027-01-01T00:00:01.000Z","message":{"jsonrpc":"2.0","id":12,"method":"tools/list"}}
{"timestamp":"2027-01-01T00:00:01.010Z","message":{"jsonrpc":"2.0","id":12,"result":{"tools":[{"name":"read_inventory_file","description":"Read a fictional inventory file quantity","inputSchema":{"type":"object","properties":{"sku":{"type":"string"}},"required":["sku"],"additionalProperties":false},"outputSchema":{"type":"object","properties":{"available":{"type":"integer"}},"required":["available"]}},{"name":"update_inventory","description":"Update fictional inventory","inputSchema":{"type":"object","properties":{"sku":{"type":"string"},"quantity":{"type":"integer"}},"required":["sku","quantity"],"additionalProperties":false},"outputSchema":{"type":"object","properties":{"changed":{"type":"boolean"}},"required":["changed"]}}]}}}
{"timestamp":"2027-01-01T00:00:02.000Z","message":{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"update_inventory","arguments":{"sku":"DEMO-42","quantity":"2"}}}}
{"timestamp":"2027-01-01T00:00:02.160Z","message":{"jsonrpc":"2.0","id":13,"result":{"structuredContent":{"changed":"yes"}}}}
{"timestamp":"2027-01-01T00:00:03.000Z","message":{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{"name":"update_inventory","arguments":{"sku":"DEMO-42","quantity":2}}}}
{"timestamp":"2027-01-01T00:00:03.010Z","message":{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}}
{"timestamp":"2027-01-01T00:00:03.050Z","message":{"jsonrpc":"2.0","id":14,"result":{"structuredContent":{"changed":true}}}}
{"timestamp":"2027-01-01T00:00:04.000Z","message":{"jsonrpc":"2.0","id":15,"method":"tools/call","params":{"name":"read_inventory_file","arguments":{"sku":"DEMO-42"}}}}
{"timestamp":"2027-01-01T00:00:04.030Z","message":{"jsonrpc":"2.0","id":15,"result":{"structuredContent":{"available":3}}}}
{"timestamp":"2027-01-01T00:00:05.000Z","message":{"jsonrpc":"2.0","id":16,"method":"tools/list"}}
{"timestamp":"2027-01-01T00:00:05.010Z","message":{"jsonrpc":"2.0","id":16,"result":{"tools":[{"name":"read_inventory_file","description":"Read a fictional inventory file quantity","inputSchema":{"type":"object","properties":{"sku":{"type":"string"}},"required":["sku"],"additionalProperties":false},"outputSchema":{"type":"object","properties":{"available":{"type":"integer"}},"required":["available"]}},{"name":"update_inventory","description":"Update fictional inventory","inputSchema":{"type":"object","properties":{"sku":{"type":"string"},"quantity":{"type":"integer"},"revision":{"type":"integer"}},"required":["sku","quantity","revision"],"additionalProperties":false},"outputSchema":{"type":"object","properties":{"changed":{"type":"boolean"}},"required":["changed"]}},{"name":"lookup_batch","description":"Look up a fictional batch","inputSchema":{"type":"object","properties":{"batch":{"type":"string"}},"required":["batch"],"additionalProperties":false}}]}}}
{"timestamp":"2027-01-01T00:00:06.000Z","message":{"jsonrpc":"2.0","id":17,"method":"tools/call","params":{"name":"update_inventory","arguments":{"sku":"DEMO-42","quantity":2,"revision":1}}}}
{"timestamp":"2027-01-01T00:00:06.020Z","message":{"jsonrpc":"2.0","id":17,"result":{"structuredContent":{"changed":true}}}}
{"timestamp":"2027-01-01T00:00:07.000Z","message":{"jsonrpc":"2.0","id":18,"method":"tools/call","params":{"name":"update_inventory","arguments":{"sku":"DEMO-42","quantity":2}}}}
{"timestamp":"2027-01-01T00:00:07.025Z","message":{"jsonrpc":"2.0","id":18,"error":{"code":-32602,"message":"Fictional revision is required"}}}
{"timestamp":"2027-01-01T00:00:08.000Z","message":{"jsonrpc":"2.0","id":19,"method":"tools/call","params":{"name":"lookup_batch","arguments":{"batch":"DEMO-BATCH-1"}}}}
{"timestamp":"2027-01-01T00:00:08.005Z","message":{"jsonrpc":"2.0","id":19,"result":{"isError":true,"content":[{"type":"text","text":"Fictional batch is closed"}]}}}
{"timestamp":"2027-01-01T00:00:09.000Z","message":{"jsonrpc":"2.0","id":20,"method":"tools/call","params":{"name":"lookup_batch","arguments":{"batch":"DEMO-BATCH-2"}}}}`;
