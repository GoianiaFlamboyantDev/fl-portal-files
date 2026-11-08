'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {PostgresLog}=require('../src/audit/adapters/postgres');
test('PostgreSQL real isolado: 12 campos, idempotência, nível 4 e conclusão monotônica',async t=>{
 if(!process.env.TEST_PG_URL)return t.skip('TEST_PG_URL somente para banco isolado de teste.');
 const adapter=new PostgresLog({databaseUrl:process.env.TEST_PG_URL,poolMax:2,timeoutMs:5000});t.after(()=>adapter.fechar());const calls=[];const original=adapter.pool.query.bind(adapter.pool);adapter.pool.query=async(...args)=>{calls.push(typeof args[0]==='string'?args[0]:args[0].text);return original(...args);};
 const r={copia_id:crypto.randomUUID(),arquivo_id:'99',usuario_id:7,nivel_seguranca:4,arquivo_versao:'7',arquivo_original_hash:'a'.repeat(64),arquivo_baixado_hash:'b'.repeat(64),iniciado_em:new Date().toISOString()};
 await adapter.registrarInicio(r);await adapter.registrarInicio(r);await assert.rejects(()=>adapter.registrarInicio({...r,usuario_id:8}),e=>e.code==='registro_conflitante');
 await adapter.consolidarResultado({copia_id:r.copia_id,situacao:'parcial'});const time=new Date().toISOString();await adapter.consolidarResultado({copia_id:r.copia_id,situacao:'concluido',concluido_em:time});await adapter.consolidarResultado({copia_id:r.copia_id,situacao:'inconclusivo'});await adapter.registrarInicio(r);
 assert.ok(calls.every(q=>/^\s*(INSERT|UPDATE)\b/.test(q)));assert.ok(calls.every(q=>!/(updated_at|deleted_at|not_deleted|fn_decrypt_text)/.test(q)));
 // SELECT only by the TEST fixture, outside the service adapter.
 const result=await original('SELECT copia_id,situacao,concluido_em AT TIME ZONE \'UTC\' AS concluido_em,nivel_seguranca,octet_length(arquivo_original_hash) AS bytes FROM sch_log.tb_arquivo_log WHERE copia_id=$1',[r.copia_id]);assert.equal(result.rows.length,1);assert.equal(result.rows[0].situacao,'concluido');assert.equal(result.rows[0].nivel_seguranca,4);assert.equal(result.rows[0].bytes,32);assert.equal(new Date(result.rows[0].concluido_em).toISOString(),time);
});
