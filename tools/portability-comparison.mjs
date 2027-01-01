import {PORTABILITY_HINTS} from './client-portability.mjs';
const TARGET='copilot-portable-json-common-fields';
const known=new Map(PORTABILITY_HINTS.map(h=>[h.code,h]));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=()=>{throw Error('Incompatible or invalid portability count evidence.');};
const integer=(n,max)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;

// Only the fixed evidence fields of a locally generated report enter pinned state.
// Guidance/freeform additions, unknown extras and raw values are never copied.
// This is not a saved artifact importer or authentication mechanism.
export function projectPortabilitySnapshot(report){
 if(!object(report)||report.version!==1||report.target!==TARGET||!['servers','mcpServers'].includes(report.inputMapping)||!integer(report.serverCount,100)||!Array.isArray(report.observations)||report.observations.length>PORTABILITY_HINTS.length)fail();
 const seen=new Map();
 for(const item of report.observations){
  if(!object(item)||typeof item.code!=='string'||seen.has(item.code))fail();
  const def=known.get(item.code);if(!def||item.scope!==def.scope)fail();
  if(def.scope==='server'){
   if(!integer(item.serverCount,report.serverCount)||item.serverCount===0)fail();
   seen.set(def.code,{code:def.code,scope:'server',serverCount:item.serverCount});
  }else{
   if(Object.hasOwn(item,'serverCount'))fail();
   seen.set(def.code,{code:def.code,scope:'file'});
  }
 }
 const status=seen.size?'review-needed':'no-listed-differences';
 if(report.status!==status||seen.has('rootMapping')!==(report.inputMapping==='servers'))fail();
 return {version:1,target:TARGET,inputMapping:report.inputMapping,serverCount:report.serverCount,status,
  observations:PORTABILITY_HINTS.filter(h=>seen.has(h.code)).map(h=>seen.get(h.code))};
}
const summarize=snapshot=>({inputMapping:snapshot.inputMapping,serverCount:snapshot.serverCount,status:snapshot.status,
 fileHintGroups:snapshot.observations.filter(h=>h.scope==='file').length,
 serverHintGroups:snapshot.observations.filter(h=>h.scope==='server').length});
export function comparePortabilitySnapshots(before,after){
 const a=projectPortabilitySnapshot(before),b=projectPortabilitySnapshot(after),am=new Map(a.observations.map(h=>[h.code,h])),bm=new Map(b.observations.map(h=>[h.code,h]));
 // Zero represents only no listed match in that valid input; do not infer
 // servers were retained, changed, removed, made safe or rendered compatible.
 return {
  schemaVersion:1,format:'mcpscope-portability-comparison',target:TARGET,preflightVersion:1,
  before:summarize(a),after:summarize(b),
  fileHints:PORTABILITY_HINTS.filter(h=>h.scope==='file').map(h=>({code:h.code,beforePresent:am.has(h.code),afterPresent:bm.has(h.code)})),
  serverHints:PORTABILITY_HINTS.filter(h=>h.scope==='server').map(h=>{
   const beforeCount=am.get(h.code)?.serverCount??0,afterCount=bm.get(h.code)?.serverCount??0;
   return {code:h.code,beforeCount,afterCount,delta:afterCount-beforeCount};
  }),
  boundary:'Aggregate listed hints from two supplied declarations only. Server hint groups can overlap; denominators can differ. Equal counts do not establish identical servers; fewer counts do not prove remediation or compatibility. No identities, effective permissions, credential resolution, endpoint contact, file conversion or risk score.'
 };
}
