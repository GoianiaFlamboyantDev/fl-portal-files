'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{spawn}=require('node:child_process');
const {identify}=require('../documents/ooxml');const {hash}=require('../utils/state');
async function javaIdentify(input,output,id,cfg,preserveEncryption=false){await new Promise((resolve,reject)=>{const child=spawn('java',['-Xmx'+cfg.javaHeap+'m','-jar',cfg.javaJar],{stdio:['pipe','pipe','pipe']});let stdout='';child.stdout.on('data',b=>{stdout+=b;if(stdout.length>65536)child.kill('SIGKILL');});child.stderr.resume();child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Object.assign(Error('Arquivo legado nao preservavel.'),{code:'legacy_not_preservable'})));child.stdin.end(JSON.stringify({input,output,copyId:id,preserveEncryption}));});}
async function prepare(message){const {input,output,copyId,password,level,ext,cfg}=message;let prepared;
 if(ext==='pdf'){
  let result;
  try{result=await require('../documents/pdf').preparePdf(message);}
  catch(e){if(e.code!=='password_required'||!message.allowPasswordNotice)throw e;
   const text='É preciso definir uma senha para proteção dos arquivos desta Unidade. Procure o Administrador da Unidade para que ele possa orientá-lo.\n';
   await fs.writeFile(output,text,{mode:0o600,flag:'wx'});result={sourceEncrypted:false,effectiveLevel:2,passwordNotice:true,preservationReason:null};
  }
  if(result.preservationReason==='inspecao_inconclusiva'){
   await fs.writeFile(output,'Não foi possível verificar com segurança a assinatura ou a proteção deste PDF. O arquivo original não foi entregue. Procure o Administrador da Unidade.\n',{mode:0o600,flag:'wx'});result.passwordNotice=true;
  }
  const data=await fs.readFile(output);if(data.length>cfg.maxOutput)throw Object.assign(Error('Saida excede limite.'),{code:'output_too_large'});
  return {...result,sha256:hash(data),size:data.length};
 }
 const source=await fs.readFile(input);
 const ole=source.subarray(0,8).equals(Buffer.from("d0cf11e0a1b11ae1","hex"));
 const htmlXls=ext==='xls' && !ole && require('../documents/xls').isHtml(source);
 if(ext==='xls' && !ole && !htmlXls)throw Object.assign(Error('Formato XLS desconhecido.'),{code:'invalid_document'});
 const sourceEncrypted=ole && (ext==='xls'?require('../documents/xls').isEncrypted(source):require("officecrypto-tool").isEncrypted(source));
 if(sourceEncrypted){
  await javaIdentify(input,output,copyId,cfg,true);
  const b=await fs.readFile(output);if(b.length>cfg.maxOutput)throw Object.assign(Error("Saida excede limite."),{code:"output_too_large"});
  return {sha256:hash(b),size:b.length,sourceEncrypted:true,preservationReason:"protecao_preexistente",effectiveLevel:2};
 }
 if(level>=3 && !password){
  if(!message.allowPasswordNotice)throw Object.assign(Error("Senha necessaria para aplicar criptografia."),{code:"password_required"});
  const notice=Buffer.from('É preciso definir uma senha para proteção dos arquivos desta Unidade. Procure o Administrador da Unidade para que ele possa orientá-lo.\n','utf8');
  await fs.writeFile(output,notice,{mode:0o600,flag:'wx'});
  return {sha256:hash(notice),size:notice.length,sourceEncrypted:false,effectiveLevel:2,passwordNotice:true};
 }
 if(['docx','pptx','xlsx'].includes(ext)){prepared=identify(source,copyId,ext,cfg);if(level>=3){const office=require('officecrypto-tool');const encrypted=office.encrypt(prepared,{password});const decoded=await office.decrypt(encrypted,{password});if(!Buffer.from(decoded).equals(prepared))throw Error('Falha de verificacao criptografica.');prepared=encrypted;}if(prepared.length>cfg.maxOutput)throw Object.assign(Error('Saida excede limite.'),{code:'output_too_large'});await fs.writeFile(output,prepared,{mode:0o600,flag:'wx'});}
 else if(['doc','xls','ppt'].includes(ext)&&(level>=3||htmlXls)){
  const intermediate=output+'.office';
  try{await require('../documents/office-worker').prepareOffice({...message,sourceFormat:htmlXls?'html':'ole',output:intermediate});await javaIdentify(intermediate,output,copyId,cfg,level>=3);}finally{await fs.rm(intermediate,{force:true});}
 }
 else if(['doc','xls','ppt'].includes(ext)&&level===2){await javaIdentify(input,output,copyId,cfg);const s=await fs.stat(output);if(s.size>cfg.maxOutput)throw Error('Saida excede limite.');}
 else throw Object.assign(Error('Formato nao habilitado para este nivel.'),{code:'unsupported_protection'});
 const b=await fs.readFile(output);return {sha256:hash(b),size:b.length,sourceEncrypted:false,preservationReason:null,effectiveLevel:level};
}
if(require.main===module){process.once('message',async m=>{try{const result=await prepare(m);process.send({ok:true,result},()=>process.exit(0));}catch(e){process.send({ok:false,code:e.code||'preparation_failed'},()=>process.exit(1));}});}
module.exports={prepare};
