'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {privateDir,atomicJson,readJson,Mutex,hash,stable}=require('../utils/state');
const {reportFailure}=require('../utils/diagnostics');
class LogDeArquivo{
 constructor(adapter,outbox){this.adapter=adapter;this.outbox=outbox;this.mutex=new Mutex();this.healthy=true;}
 async init(){await privateDir(this.outbox);if(this.adapter.init){try{await this.adapter.init();this.healthy=true;}catch(e){this.healthy=false;reportFailure('audit_init',e);}}}
 async registrarInicio(r){if(![null,'assinatura_preexistente','protecao_preexistente','inspecao_inconclusiva'].includes(r.arquivo_original_motivo_preservacao??null))throw Error('Motivo de preservacao invalido.');if(r.arquivo_original_protegido!=null&&typeof r.arquivo_original_protegido!=='boolean')throw Error('Origem da protecao invalida.');if(!['2','3','4'].includes(String(r.nivel_seguranca))||![r.arquivo_original_hash,r.arquivo_baixado_hash].every(h=>/^[0-9a-f]{64}$/.test(h)))throw Error('Evento de log invalido.');try{const ack=await this.adapter.registrarInicio(r);this.healthy=true;return ack;}catch(e){this.healthy=false;reportFailure('audit_start',e);throw e;}}
 async consolidarResultado(e){return this.mutex.run(async()=>{const p=path.join(this.outbox,e.copia_id+'.json');const old=await readJson(p);const event=old?.situacao==='concluido'?old:e;await atomicJson(p,event);try{const ack=await this.adapter.consolidarResultado(event);await fs.rm(p,{force:true});this.healthy=true;return ack;}catch(e){this.healthy=false;reportFailure('audit_finish',e);return {aceito:false,pendente:true};}});}
 async replay(){return this.mutex.run(async()=>{for(const n of await fs.readdir(this.outbox)){if(!/^[a-f0-9-]{36}\.json$/.test(n))continue;const p=path.join(this.outbox,n);try{await this.adapter.consolidarResultado(await readJson(p));await fs.rm(p);this.healthy=true;}catch(e){this.healthy=false;reportFailure('audit_replay',e);break;}}});}
 async fechar(){await this.adapter.fechar();}
}
function criarLogDeArquivo(cfg){const a=cfg.log.backend==='postgres'?new (require('./adapters/postgres').PostgresLog)(cfg.log):new (require('./adapters/file').FileLog)(cfg.auditDir);return new LogDeArquivo(a,cfg.outboxDir);}
module.exports={LogDeArquivo,criarLogDeArquivo};
