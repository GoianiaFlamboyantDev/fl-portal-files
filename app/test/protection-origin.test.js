'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {FileLog}=require('../src/audit/adapters/file');
test('origem da proteção é persistida e faz parte da identidade',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'origin-log-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const log=new FileLog(dir);
 for(const value of [true,false,null]){
  const r={copia_id:crypto.randomUUID(),arquivo_original_protegido:value};await log.registrarInicio(r);await log.registrarInicio(r);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir,r.copia_id+'.json'))).arquivo_original_protegido,value);
  await assert.rejects(()=>log.registrarInicio({...r,arquivo_original_protegido:value===true?false:true}),e=>e.code==='registro_conflitante');
 }
 const old={copia_id:crypto.randomUUID()};await log.registrarInicio(old);await log.registrarInicio({...old,arquivo_original_protegido:null});
});

test('motivo de preservação: identidade idempotente e SQL parametrizado',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'origin-reason-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const log=new FileLog(dir);
 const r={copia_id:crypto.randomUUID(),arquivo_original_protegido:true,arquivo_original_motivo_preservacao:'protecao_preexistente'};
 await log.registrarInicio(r);await log.registrarInicio(r);
 await assert.rejects(()=>log.registrarInicio({...r,arquivo_original_motivo_preservacao:'assinatura_preexistente'}),e=>e.code==='registro_conflitante');
 const {PostgresLog}=require('../src/audit/adapters/postgres');const adapter=Object.create(PostgresLog.prototype);
 let calls=0;adapter.pool={query:async(q,v)=>{calls++;assert(q.includes('arquivo_original_motivo_preservacao IS NOT DISTINCT FROM'));assert.equal(v.length,10);assert.equal(v[9],'protecao_preexistente');return {rowCount:1};}};
 await adapter.registrarInicio({...r,arquivo_original_hash:'a'.repeat(64),arquivo_baixado_hash:'b'.repeat(64)});assert.equal(calls,1);
});
