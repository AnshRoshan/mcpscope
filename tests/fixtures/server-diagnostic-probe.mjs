import assert from 'node:assert/strict';
import {start} from '../../server.mjs';
// An actual successful schema review can issue validator warnings. No real
// credentials or external endpoints; this deliberately uses a fictional format.
const app=await start(0),base='http://127.0.0.1:'+app.address().port;
try{
 const tool={name:'fictional_note',inputSchema:{type:'object'},outputSchema:{type:'object',properties:{value:{type:'string',format:'SYNTHETIC_UNRETAINED_SCHEMA_FMT'}}}};
 const rows=[{tools:[tool]},{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:tool.name}},{jsonrpc:'2.0',id:1,result:{structuredContent:{value:'fictional'}}}];
 const send=text=>fetch(base+'/api/capture',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Fictional test',text})});
 const first=await send(JSON.stringify(rows));assert.equal(first.status,200);
 const result=await first.json();assert.equal(result.frames[0].status,'ok');
 const next=await send(JSON.stringify({tools:[{name:'ordinary',inputSchema:{type:'object'}}]}));assert.equal(next.status,200);assert.equal((await next.json()).tools[0].name,'ordinary');
 console.log('Fictional review completed and admission recovered.');
}finally{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));}
