import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceLimits,workspaceSerializedBytes,workspaceUsage} from '../src/lib/workspace-capacity';

test('workspace allowance uses exact serialized UTF-8 size, not character count or payload size',()=>{
 const data={captures:[{name:'fictional example Ω'}],frames:[{payload:'界 😀'}],snapshots:[{surface:[]}]};
 const expected=Buffer.byteLength(JSON.stringify(data),'utf8');
 assert.equal(workspaceSerializedBytes(data),expected);
 assert.ok(expected>JSON.stringify(data).length);
 assert.deepEqual(workspaceUsage(data),{
  captures:{used:1,limit:10,remaining:9},
  snapshots:{used:1,limit:50,remaining:49},
  serialized:{used:expected,limit:8_388_608,remaining:8_388_608-expected},
  frames:1,
 });
});

test('workspace capacity includes empty structure and counts slots separately from bytes',()=>{
 const empty={captures:[],frames:[],snapshots:[]};
 const baseline=Buffer.byteLength(JSON.stringify(empty));
 assert.ok(baseline>0);
 assert.deepEqual(workspaceUsage(empty).serialized,{used:baseline,limit:workspaceLimits.bytes,remaining:workspaceLimits.bytes-baseline});
 const full={captures:Array.from({length:workspaceLimits.captures},()=>({})),frames:[],snapshots:Array.from({length:workspaceLimits.snapshots},()=>({}))};
 assert.equal(workspaceUsage(full).captures.remaining,0);
 assert.equal(workspaceUsage(full).snapshots.remaining,0);
 assert.ok(workspaceUsage(full).serialized.remaining>0);
 const atLimit={captures:[],frames:[],snapshots:[{payload:''}]};
 const prefix=workspaceSerializedBytes(atLimit);
 atLimit.snapshots[0].payload='x'.repeat(workspaceLimits.bytes-prefix);
 assert.deepEqual(workspaceUsage(atLimit).serialized,{used:workspaceLimits.bytes,limit:workspaceLimits.bytes,remaining:0});
 atLimit.snapshots[0].payload+='x';
 assert.equal(workspaceUsage(atLimit).serialized.used,workspaceLimits.bytes+1);
 assert.equal(workspaceUsage(atLimit).serialized.remaining,0);
});
