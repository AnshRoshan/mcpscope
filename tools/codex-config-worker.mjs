import {parentPort,workerData} from 'node:worker_threads';
import {projectCodexToml} from './codex-config-projection.mjs';
// Do not emit exception messages, which can include original parser source text.
try{parentPort.postMessage({ok:true,report:projectCodexToml(workerData)});}
catch{parentPort.postMessage({ok:false});}
