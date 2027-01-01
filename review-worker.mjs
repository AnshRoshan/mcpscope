import {parentPort,workerData} from 'node:worker_threads';
import {parseCapture, inspectTools, inspectResults, redact} from './src/lib/analysis.ts';
import {scan} from './tools/engine.mjs';
function bound(root){
 const stack=[[root,0]];let count=0;
 while(stack.length){const [x,depth]=stack.pop();if(++count>50000||depth>32)throw Error('Input structure exceeds review limits.');
 if(x&&typeof x==='object'){const values=Object.values(x);if(values.length>2000)throw Error('Input contains too many child fields.');for(const v of values)stack.push([v,depth+1]);}}
}
try{
 let result;
 if(workerData.kind==='config'){
  const value=JSON.parse(workerData.body);bound(value);result=scan(value);
 }else if(workerData.kind==='capture'){
  const {name,text}=JSON.parse(workerData.body);
  if(typeof name!=='string'||!name.trim()||typeof text!=='string')throw Error('A capture name and valid JSON/JSONL are required.');
  // parseCapture independently enforces the input limits and redacts before retaining.
  const capture=parseCapture(text);bound(capture);
  result={name:String(redact(name.slice(0,80))),...capture,inspection:redact(inspectTools(capture.tools)),resultIssues:redact(inspectResults(capture.frames,capture.tools))};
 }else throw Error('Unknown review type.');
 parentPort.postMessage({ok:true,data:result});
}catch{
 // Never echo parser errors that may contain the user's input.
 parentPort.postMessage({ok:false,error:workerData.kind==='config'?'Configuration could not be reviewed. Check valid JSON, supported object shape, and review limits.':'Capture could not be reviewed. Check valid JSON or JSONL, supported structure, and review limits.'});
}
