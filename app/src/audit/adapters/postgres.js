'use strict';
const {Pool}=require('pg');
const {reportFailure}=require('../../utils/diagnostics');
class PostgresLog{
 constructor(cfg){this.pool=new Pool({connectionString:cfg.databaseUrl,max:cfg.poolMax,connectionTimeoutMillis:cfg.timeoutMs,idleTimeoutMillis:30000,query_timeout:cfg.timeoutMs,statement_timeout:cfg.timeoutMs,ssl:cfg.ssl?{rejectUnauthorized:true,...(cfg.ca?{ca:cfg.ca}:{})}:undefined,options:'-c timezone=UTC'});this.pool.on('error',e=>reportFailure('audit_pool',e));}
 async init(){const c=await this.pool.connect();c.release();}
 async registrarInicio(r){const q=`INSERT INTO sch_log.tb_arquivo_log AS l
 (arquivo_id,usuario_id,copia_id,nivel_seguranca,arquivo_versao,arquivo_original_hash,arquivo_baixado_hash,iniciado_em,concluido_em,situacao,created_at,arquivo_original_protegido,arquivo_original_motivo_preservacao)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,'iniciado',$8,$9,$10)
 ON CONFLICT (copia_id) DO UPDATE SET copia_id=l.copia_id
 WHERE l.arquivo_id=EXCLUDED.arquivo_id AND l.usuario_id=EXCLUDED.usuario_id
 AND l.nivel_seguranca=EXCLUDED.nivel_seguranca AND l.arquivo_versao=EXCLUDED.arquivo_versao
 AND l.arquivo_original_hash=EXCLUDED.arquivo_original_hash AND l.arquivo_baixado_hash=EXCLUDED.arquivo_baixado_hash
 AND l.arquivo_original_protegido IS NOT DISTINCT FROM EXCLUDED.arquivo_original_protegido
 AND l.arquivo_original_motivo_preservacao IS NOT DISTINCT FROM EXCLUDED.arquivo_original_motivo_preservacao
 RETURNING copia_id`;
 const v=[r.arquivo_id,r.usuario_id,r.copia_id,r.nivel_seguranca,r.arquivo_versao,Buffer.from(r.arquivo_original_hash,'hex'),Buffer.from(r.arquivo_baixado_hash,'hex'),r.iniciado_em,r.arquivo_original_protegido??null,r.arquivo_original_motivo_preservacao??null];
 const result=await this.pool.query(q,v);if(result.rowCount!==1)throw Object.assign(Error('Conflito de identidade do log.'),{code:'registro_conflitante'});return {aceito:true,chave:r.copia_id};}
 async consolidarResultado(e){const result=await this.pool.query(`UPDATE sch_log.tb_arquivo_log SET
 situacao=CASE WHEN situacao='concluido' THEN situacao WHEN $2='concluido' THEN 'concluido'
 WHEN situacao='parcial' AND $2='iniciado' THEN situacao ELSE $2 END,
 concluido_em=CASE WHEN situacao='concluido' THEN concluido_em WHEN $2='concluido' THEN $3 ELSE NULL END
 WHERE copia_id=$1 RETURNING copia_id`,[e.copia_id,e.situacao,e.concluido_em||null]);if(result.rowCount!==1)throw Error('Inicio de log nao confirmado.');return {aceito:true,chave:e.copia_id};}
 async fechar(){await this.pool.end();}
}
module.exports={PostgresLog};
