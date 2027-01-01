import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareSurfaces} from '../src/lib/surface.ts';
import type {Tool} from '../src/lib/analysis';
const compare=(field:'inputSchema'|'outputSchema',before:unknown,after:unknown)=>
 compareSurfaces([{name:'fictional_lookup',[field]:before} as Tool],[{name:'fictional_lookup',[field]:after} as Tool]);
for(const field of ['inputSchema','outputSchema'] as const){
 test(`${field}: malformed properties containers are not silently treated as empty maps`,()=>{
  for(const invalid of [null,[],true,0,'fixture']){
   const a=compare(field,{type:'object',properties:{}},{type:'object',properties:invalid});
   assert.equal(a.length,1);
   assert.ok(a[0].breaking);assert.match(a[0].detail,/properties.*malformed/);
   const b=compare(field,{type:'object',properties:invalid},{type:'object',properties:{x:{type:'string'}}});
   assert.equal(b.length,1);
   assert.match(b[0].detail,/properties.*malformed/);
   assert.ok(!b.some(c=>c.detail.endsWith('added')));
  }
 });
 test(`${field}: malformed required definitions cannot disappear through set-like comparison`,()=>{
  for(const invalid of [['x','x'],['x',42],{x:true},'x',null]){
   const a=compare(field,{type:'object',required:['x']},{type:'object',required:invalid});
   assert.equal(a.length,1);
   assert.ok(a[0].breaking);assert.equal(a[0].kind,'schema');assert.match(a[0].detail,/required.*malformed/);
   const b=compare(field,{type:'object',required:invalid},{type:'object',required:['x']});
   assert.equal(b.length,1);
   assert.equal(b[0].kind,'schema');assert.match(b[0].detail,/required.*malformed/);
   assert.ok(!b.some(c=>c.detail.includes('became required')||c.detail.includes('no longer required')));
  }
 });
 test(`${field}: valid required and property comparisons retain their semantics`,()=>{
  assert.deepEqual(compare(field,{type:'object'},{type:'object',properties:{},required:[]}),[]);
  assert.deepEqual(compare(field,{required:['x','y']},{required:['y','x']}),[]);
  const a=compare(field,{properties:{x:{type:'string'}},required:[]},{properties:{x:{type:'string'},y:{type:'number'}},required:['x']});
  assert.ok(a.some(c=>c.detail===field+'.y added'));
  assert.ok(a.some(c=>c.detail===field+'.x became required'));
  const b=compare(field,{properties:{x:{type:'string'}},required:['x']},{properties:{},required:[]});
  assert.ok(b.some(c=>c.detail===field+'.x removed'));
  assert.ok(b.some(c=>c.detail===field+'.x no longer required'));
 });
 test(`${field}: unchanged malformed keyword does not itself create artificial drift`,()=>{
  assert.deepEqual(compare(field,{type:'object',properties:null,required:['x','x']},{type:'object',properties:null,required:['x','x']}),[]);
  const a=compare(field,{type:'object',properties:null,required:['x','x']},{type:'object',properties:null,required:['x','x'],additionalProperties:false});
  assert.equal(a.length,1);assert.match(a[0].detail,/root constraints changed/);
 });
}
