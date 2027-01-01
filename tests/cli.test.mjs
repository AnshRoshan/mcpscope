import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
const run=(...args)=>spawnSync(process.execPath,['tools/blastmap.mjs',...args],{encoding:'utf8'});
test('static CLI scan, gated status, report and comparable drift use bounded fictional data',{timeout:15000},async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'mcpscope-cli-'));
 try{
 const config=join(tmp,'config.json'),reduced=join(tmp,'reduced.json'),before=join(tmp,'before.json'),after=join(tmp,'after.json'),html=join(tmp,'report.html');
 const original=JSON.stringify({mcpServers:{example:{command:'DO_NOT_EXECUTE_CLI',env:{DEMO_TOKEN:'SYNTHETIC_DO_NOT_OUTPUT'},tools:[{name:'read_email'},{name:'send_message'}]}}});
 await writeFile(config,original);await writeFile(reduced,JSON.stringify({mcpServers:{example:{tools:[{name:'read_email'}]}}}));
 const result=run('scan',config,'--artifact',before,'--out',html,'--fail-on','high');assert.equal(result.status,2,result.stderr);
 const report=JSON.parse(await readFile(before,'utf8'));assert.ok(report.findings.some(f=>f.ruleId==='injection-write'));assert.ok(!(await readFile(html,'utf8')).includes('SYNTHETIC_DO_NOT_OUTPUT'));assert.ok(!JSON.stringify(report).includes('DO_NOT_EXECUTE_CLI'));
 assert.equal(run('scan',reduced,'--artifact',after).status,0);
 const diff=run('diff',before,after);assert.equal(diff.status,0);assert.ok(JSON.parse(diff.stdout).resolved.length>0);assert.equal(JSON.parse(diff.stdout).coverageLimited,false);
 assert.equal(run('report',before,join(tmp,'review.html')).status,0);
 const invalid=join(tmp,'invalid.json');assert.notEqual(run('scan',config,'--artifact',invalid,'--fail-on','unknown').status,0);await assert.rejects(stat(invalid),{code:'ENOENT'});
 assert.notEqual(run('scan',config,'--artifact',config).status,0);assert.equal(await readFile(config,'utf8'),original);
 assert.notEqual(run('report',before,html).status,0);
 await writeFile(after,JSON.stringify({...report,rulesVersion:'different'}));assert.notEqual(run('diff',before,after).status,0);
 }finally{const target=await realpath(tmp),parent=await realpath(tmpdir()),rel=relative(parent,target);assert.ok(rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&basename(target).startsWith('mcpscope-cli-'));await rm(target,{recursive:true,force:true});}
});
