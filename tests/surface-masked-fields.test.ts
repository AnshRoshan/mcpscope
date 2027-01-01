import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCapture,type Tool} from '../src/lib/analysis';
import {projectSavedSurface} from '../src/lib/saved-surface';
import {compareSurfaces} from '../src/lib/surface';
const tokenA='sk-SYNTHETIC_FIELD_A_12345',tokenB='sk-SYNTHETIC_FIELD_B_12345';
const tool=(fields:Partial<Tool>):Tool=>({name:'fixture',inputSchema:{type:'object'},...fields});
const observed=(value:Tool)=>parseCapture(JSON.stringify({tools:[value]})).tools;
const supplied=(value:Tool)=>projectSavedSurface({format:'mcpscope/capture-1',partial:false,frameCoverage:'all-retained',frames:[],capture:{name:'Fixture',createdAt:'2026-05-16T12:00:00.000Z',frameCount:0,tools:observed(value),surfaceObserved:true,surfaceCoverage:'observed'}}).surface;
function expectAmbiguous(changes:ReturnType<typeof compareSurfaces>,field:string){
 const matches=changes.filter(c=>c.detail.startsWith(field));assert.equal(matches.length,1);const [change]=matches;assert.equal(change.tool,'fixture');assert.equal(change.kind,'ambiguous');assert.equal(change.breaking,false);assert.match(change.detail,/masked.*indeterminate/i);
}
test('redacted key collisions in known tool schema never establish equal fields across a saved surface',()=>{
 const a=tool({inputSchema:{type:'object',properties:{[tokenA]:{type:'string'}}}}),b=tool({inputSchema:{type:'object',properties:{[tokenB]:{type:'string'}}}});
 const before=supplied(a),after=observed(b);assert.deepEqual(before,after);assert.ok(JSON.stringify(before).includes('[REDACTED KEY]'));
 const changes=compareSurfaces(before,after);expectAmbiguous(changes,'inputSchema');assert.equal(changes.length,1);
});
test('different raw masked schema value constraints cannot be compared as exact values',()=>{
 const a=tool({outputSchema:{type:'object',properties:{value:{const:tokenA}}}}),b=tool({outputSchema:{type:'object',properties:{value:{const:tokenB}}}});
 const before=observed(a),after=supplied(b);assert.deepEqual(before,after);assert.ok(JSON.stringify(before).includes('[REDACTED]'));
 const changes=compareSurfaces(before,after);expectAmbiguous(changes,'outputSchema');assert.equal(changes.length,1);
});
test('masked key/property differences remain uncertain, while other ordinary schema field changes remain visible',()=>{
 const a=tool({inputSchema:{type:'object',properties:{[tokenA]:{type:'integer'}}},outputSchema:{type:'object',properties:{x:{type:'integer'}}}}),b=tool({inputSchema:{type:'object',properties:{[tokenB]:{type:'string'}}},outputSchema:{type:'object',properties:{x:{type:'string'}}}});
 const changes=compareSurfaces(supplied(a),observed(b));expectAmbiguous(changes,'inputSchema');assert.ok(changes.some(c=>c.kind==='schema'&&c.breaking&&c.detail==='outputSchema.x changed; inspect constraints.'));assert.equal(changes.length,2);
});
test('literal placeholders, descriptions and annotations are indeterminate even if labels appear identical',()=>{
 const a=tool({inputSchema:{properties:{'[REDACTED KEY 2]':{type:'number'}}},description:'documentation '+tokenA,annotations:{reference:tokenA}}),b=tool({inputSchema:{properties:{'[REDACTED KEY 2]':{type:'number'}}},description:'documentation '+tokenB,annotations:{reference:tokenB}});
 const changes=compareSurfaces(supplied(a),observed(b));for(const field of ['inputSchema','description','annotations'])expectAmbiguous(changes,field);assert.equal(changes.length,3);
});
test('ordinary names, schemas, description, annotations and textual REDACTED prose still compare normally',()=>{
 const a=tool({description:'REDACTED prose',inputSchema:{type:'object',properties:{value:{type:'integer'}}},annotations:{readOnlyHint:true}}),b=tool({description:'Updated prose',inputSchema:{type:'object',properties:{value:{type:'string'}}},annotations:{readOnlyHint:false}});
 const changes=compareSurfaces(supplied(a),observed(b));assert.ok(changes.some(c=>c.kind==='schema'&&c.breaking));assert.ok(changes.some(c=>c.kind==='description'&&!c.breaking));assert.ok(changes.some(c=>c.kind==='annotations'&&c.breaking));assert.ok(!changes.some(c=>c.kind==='ambiguous'));
});
