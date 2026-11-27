'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {reportFailure}=require('../src/utils/diagnostics');
const {LogDeArquivo}=require('../src/audit/logDeArquivo');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
test('diagnostico conserva codigos/etapas sem mensagem, senha, SQL ou URL',()=>{
 const old=console.error,lines=[];console.error=v=>lines.push(v);
 try{const cause=Object.assign(Error('postgres://user:SECRET@host/db; SQL values SECRET'),{code:'ENOTFOUND'});const error=Object.assign(Error('SECRET'),{code:'audit_unavailable',cause});const id=reportFailure('request_files',error);const event=JSON.parse(lines[0]);assert.equal(event.reference,id);assert.deepEqual(event.codes,['audit_unavailable','ENOTFOUND']);assert.equal(event.stage,'request_files');assert.ok(!lines[0].includes('SECRET'));}finally{console.error=old;}
});
test('falha de conexao de auditoria e diagnosticada e permanece degradada',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'files-log-diagnostic-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const old=console.error,events=[];console.error=v=>events.push(JSON.parse(v));
 try{const log=new LogDeArquivo({async init(){throw Object.assign(Error('SECRET'),{code:'ENOTFOUND'});}},root);await log.init();assert.equal(log.healthy,false);assert.equal(events[0].stage,'audit_init');assert.deepEqual(events[0].codes,['ENOTFOUND']);assert.ok(!JSON.stringify(events).includes('SECRET'));}finally{console.error=old;}
});
