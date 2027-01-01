import {test} from 'node:test';
import assert from 'node:assert/strict';
import {start} from '../server.mjs';
const timestamp='2027-01-01T00:00:00.000Z';
const description='shell delete upload file system prompt';
function fixture(count,format){
 const tools=Array.from({length:count},(_,i)=>({name:'fictional_'+i,description}));
 return format==='mcporter'?[{jsonrpc:'2.0',id:1,method:'tools/list',_meta:{server:'fictional',dir:'send',ts:timestamp}},{jsonrpc:'2.0',id:1,result:{tools},_meta:{server:'fictional',dir:'recv',ts:timestamp}}].map(row=>JSON.stringify(row)).join('\n'):JSON.stringify({tools});
}
test('generic and recorder captures enforce the same final inspection limits and recover',{timeout:15000},async()=>{
 const server=await start(0),base='http://127.0.0.1:'+server.address().port;
 async function review(count,format){
  const text=fixture(count,format);assert.ok(Buffer.byteLength(text)<40000,'small deterministic synthetic input only');
  const response=await fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional boundary',text,...(format?{format}:{})})});
  return {status:response.status,value:await response.json()};
 }
 try{
  for(const format of [undefined,'mcporter']){
   // Each synthetic tool matches five static indicators; no schemas or repeated expensive validation.
   const exact=await review(400,format);assert.equal(exact.status,200);const capture=format?exact.value.captures[0]:exact.value;
   assert.equal(capture.tools.length,400);assert.equal(capture.inspection.findings.length,2000);
   const over=await review(401,format);assert.equal(over.status,400);assert.deepEqual(Object.keys(over.value),['error']);assert.match(over.value.error,/review limits/);assert.ok(!over.value.error.includes(description));
   const recovered=await review(1,format);assert.equal(recovered.status,200,'over-budget review must release admission');assert.equal((format?recovered.value.captures[0]:recovered.value).inspection.findings.length,5);
  }
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
