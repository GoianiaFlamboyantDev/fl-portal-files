'use strict';
const path=require('node:path');const {atomicJson,readJson,Mutex,stable}=require('../../utils/state');
class FileLog{
 constructor(dir){this.dir=dir;this.mutex=new Mutex();}
 async registrarInicio(r){return this.mutex.run(async()=>{const p=path.join(this.dir,r.copia_id+'.json');const old=await readJson(p);if(old){for(const k of ['arquivo_id','usuario_id','nivel_seguranca','arquivo_versao','arquivo_original_hash','arquivo_baixado_hash','arquivo_original_protegido','arquivo_original_motivo_preservacao'])if(stable(old[k]??null)!==stable(r[k]??null))throw Object.assign(Error('Identidade do log divergente.'),{code:'registro_conflitante'});}else await atomicJson(p,{...r,situacao:'iniciado',concluido_em:null,created_at:r.iniciado_em});return {aceito:true,chave:r.copia_id};});}
 async consolidarResultado(e){return this.mutex.run(async()=>{const p=path.join(this.dir,e.copia_id+'.json');const r=await readJson(p);if(!r)throw Error('Inicio nao registrado.');if(r.situacao!=='concluido'){r.situacao=e.situacao;r.concluido_em=e.concluido_em||null;await atomicJson(p,r);}return {aceito:true,chave:e.copia_id};});}
 async fechar(){}
}
module.exports={FileLog};
