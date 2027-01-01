import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scan } from '../tools/engine.mjs';
import { parseCapture, inspectTools, inspectResults } from '../src/lib/analysis.ts';
import { summarizeToolMetrics } from '../src/lib/metrics.ts';

test('downloadable configuration example agrees with the public guide', () => {
 const report = scan(JSON.parse(readFileSync(new URL('../docs/examples/config.json', import.meta.url), 'utf8')));
 assert.equal(report.score, 15);
 assert.equal(report.triples.length, 2);
 assert.deepEqual(report.findings.map(f => [f.ruleId, f.severity]), [['injection-write', 'high']]);
});

test('downloadable recorded example preserves documented match, latency and pagination evidence', () => {
 const capture = parseCapture(readFileSync(new URL('../docs/examples/capture.json', import.meta.url), 'utf8'));
 assert.equal(capture.surfaceCoverage, 'pagination-observed');
 assert.equal(capture.frames.length, 3);
 assert.deepEqual(capture.frames.map(f => [f.method, f.status, f.durationMs]), [['tools/list','ok',10],['tools/call','ok',25],['tools/call','pending',null]]);
 assert.equal(capture.tools.length, 2);
 assert.deepEqual(inspectTools(capture.tools).violations, []);
 assert.deepEqual(inspectResults(capture.frames, capture.tools), []);
 const metrics = summarizeToolMetrics(capture.frames);
 const read = metrics.find(x => x.tool === 'read_ticket');
 const lookup = metrics.find(x => x.tool === 'lookup_ticket');
 assert.equal(read.matched, 1); assert.equal(read.p50, 25);
 assert.equal(lookup.unresolved, 1); assert.equal(lookup.meanOut, null);
});
