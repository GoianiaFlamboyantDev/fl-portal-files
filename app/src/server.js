'use strict';
const http=require('node:http'),crypto=require('node:crypto'),path=require('node:path'),fs=require('node:fs/promises');
const {Readable,Transform}=require('node:stream'),{pipeline}=require('node:stream/promises');
const {loadConfig}=require('./config/env'),{verifyMediaToken}=require('./utils/jwt'),{sendJson,sendError,responseHeaders}=require('./utils/http');
const {createStorageRegistry}=require('./storage/registry'),{LocalStorage}=require('./storage/local'),{JobManager,validateTarget,positive}=require('./jobs/manager'),{criarLogDeArquivo}=require('./audit/logDeArquivo');
const {HttpError}=require('./utils/errors');
const {reportFailure}=require('./utils/diagnostics');
function mergeRanges(ranges,start,end){if(end<start)return ranges;const all=[...ranges,[start,end]].sort((a,b)=>a[0]-b[0]);const out=[];for(const r of all){const p=out.at(-1);if(p&&r[0]<=p[1]+1)p[1]=Math.max(p[1],r[1]);else out.push([...r]);}if(out.length>1000)return ranges;return out;}
async function createApplication(cfg,options={}){
 const registry=options.registry||createStorageRegistry(cfg),log=options.log||criarLogDeArquivo(cfg),jobs=new JobManager(cfg,registry),copies=new LocalStorage('copies',{root:cfg.copyDir});await log.init();await jobs.init();
 const active=new Map(),usedJti=new Map();let requests=0,bytes=0,lastSweep=0;
 const internal=(req,scope,raw)=>{let p;try{p=verifyMediaToken((req.headers.authorization||'').replace(/^Bearer /,''),cfg.internalJwt);}catch{throw new HttpError(401,'invalid_api_token','Autenticacao interna invalida.');}if(p.scope!==scope)throw new HttpError(403,'invalid_scope','Escopo invalido.');if(raw&&p.body_sha256!==crypto.createHash('sha256').update(raw).digest('hex'))throw new HttpError(401,'invalid_body_signature','Corpo nao autorizado.');const now=Date.now();if(now-lastSweep>10000){for(const[k,v]of usedJti)if(v*1000<now)usedJti.delete(k);lastSweep=now;}if(usedJti.has(p.jti))throw new HttpError(409,'replayed_token','Token interno reutilizado.');if(usedJti.size>=50000)throw new HttpError(503,'auth_capacity','Capacidade temporariamente esgotada.');usedJti.set(p.jti,p.exp);return p;};
 async function body(req){let total=0;const chunks=[];for await(const c of req){total+=c.length;if(total>65536)throw new HttpError(413,'body_too_large','Pedido muito grande.');chunks.push(c);}return Buffer.concat(chunks);}
 async function deliver(req,res,url){const tokenPath=url.pathname==='/files'?'':url.pathname.slice(7);if(tokenPath.includes('/'))throw new HttpError(404,'not_found','Rota nao encontrada.');const qp=url.searchParams.get('token');if(qp&&tokenPath&&qp!==tokenPath)throw new HttpError(400,'conflicting_tokens','Tokens divergentes.');let claims;try{claims=verifyMediaToken(qp||tokenPath,cfg.jwt);}catch{throw new HttpError(401,'invalid_token','Token invalido ou expirado.');}
  for(const k of ['policy_version','filename','mime','code'])if(typeof claims[k]!=='string'||!claims[k]||claims[k].length>512)throw new HttpError(401,'invalid_claims','Claims incompletos.');positive(claims.unidade_id,'unidade_id',true);positive(claims.arquivo_pasta_id,'arquivo_pasta_id',true);
  if(![1,2,3,4].includes(claims.security_level)||claims.password!==undefined)throw new HttpError(401,'invalid_claims','Nivel invalido.');
  if(claims.disposition!==undefined&&!['inline','attachment'].includes(claims.disposition))throw new HttpError(401,'invalid_claims','Apresentacao invalida.');
  let j,storage,ref,metadata;
  if(claims.security_level===1){if(claims.scope!=='original'||claims.copy_id)throw new HttpError(403,'invalid_scope','Escopo invalido.');validateTarget(claims,registry);storage=registry.get(claims.storage);ref={...claims,fileId:claims.file_id};}
  else{if(claims.scope!=='copy'||!claims.copy_id)throw new HttpError(403,'invalid_scope','Escopo invalido.');j=await jobs.get(claims.copy_id);if(!j)throw new HttpError(404,'copy_not_found','Copia nao encontrada.');if(j.status!=='ready'||j.expiresAt<=Date.now())throw new HttpError(410,'copy_expired','Copia indisponivel ou expirada.');
   const expected={arquivo_id:j.params.arquivo_id,usuario_id:j.params.usuario_id,arquivo_versao:j.params.arquivo_versao,unidade_id:j.params.unidade_id,arquivo_pasta_id:j.params.arquivo_pasta_id,security_level:j.effectiveLevel||j.params.security_level,policy_version:j.params.policy_version,mime:j.passwordNotice?'text/plain':j.params.mime,filename:j.passwordNotice?'aviso-protecao-arquivo.txt':j.params.filename,storage:'copies',path:j.id+'/'+(j.passwordNotice?'aviso-protecao-arquivo.txt':j.params.filename),sub:String(j.params.usuario_id)};
   for(const[k,v]of Object.entries(expected))if(String(claims[k])!==String(v))throw new HttpError(403,'copy_mismatch','Token nao corresponde a copia.');if(j.passwordNotice&&claims.disposition==='inline')throw new HttpError(403,'copy_mismatch','Aviso requer download.');if(claims.exp>Math.floor(j.expiresAt/1000))throw new HttpError(403,'retention_exceeded','Token excede retencao.');storage=copies;ref={...claims,path:j.id+'/file',etag:'"'+j.sha256+'"'};
  }
  const ctl=new AbortController();const abort=()=>{if(!res.writableFinished)ctl.abort();};req.once('aborted',abort);res.once('close',abort);
  let stream;
  try{
   if(req.method==='HEAD'){metadata=await storage.getMetadata(ref,{signal:ctl.signal});responseHeaders(res,200,{contentType:metadata.mime,contentLength:metadata.size,acceptRanges:metadata.acceptRanges||'none',etag:metadata.etag,lastModified:metadata.lastModified},ref);res.end();return;}
   stream=await storage.createReadStream(ref,{range:req.headers.range,ifRange:req.headers['if-range'],signal:ctl.signal});const h=stream.headers||{};const nodeStream=stream.body?.pipe?stream.body:Readable.fromWeb(stream.body);stream.body=nodeStream;
   if(![200,206].includes(stream.statusCode))throw new HttpError(502,'invalid_origin_status','Resposta da origem invalida.');
   if(j){jobs.active.set(j.id,(jobs.active.get(j.id)||0)+1);await jobs.mutate(j.id,async v=>{if((!v.passwordNotice||v.preservationReason==='inspecao_inconclusiva')&&!v.audit.started){const at=new Date().toISOString();await log.registrarInicio({copia_id:v.id,arquivo_id:v.params.arquivo_id,usuario_id:v.params.usuario_id,nivel_seguranca:v.effectiveLevel||v.params.security_level,arquivo_original_motivo_preservacao:v.preservationReason??null,arquivo_original_protegido:typeof v.sourceEncrypted==='boolean'?v.sourceEncrypted:null,arquivo_versao:v.params.arquivo_versao,arquivo_original_hash:v.originalHash,arquivo_baixado_hash:v.sha256,iniciado_em:at});v.audit.started=at;}});}
   const id=crypto.randomUUID();active.set(id,{id,copy_id:j?.id||null,started_at:new Date().toISOString(),level:claims.security_level,bytes:0});let written=0,completed=false;
   const count=new Transform({transform(chunk,enc,cb){written+=chunk.length;bytes+=chunk.length;const a=active.get(id);if(a)a.bytes=written;cb(null,chunk);}});
   responseHeaders(res,stream.statusCode,h,ref);
   try{await pipeline(nodeStream,count,res,{signal:ctl.signal});completed=res.writableFinished&&(h.contentLength==null||Number(h.contentLength)===written);}catch(e){if(!ctl.signal.aborted&&!res.destroyed)res.destroy();}finally{active.delete(id);if(j){await jobs.mutate(j.id,async v=>{if(v.passwordNotice){if(v.preservationReason==='inspecao_inconclusiva')await log.consolidarResultado({copia_id:v.id,situacao:'inconclusivo',concluido_em:null});return;}let start=0,end=v.size-1;if(stream.statusCode===206){const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(h.contentRange));if(!m||Number(m[3])!==v.size){completed=false;}else{start=Number(m[1]);end=Number(m[2]);}}if(completed)v.coverage=mergeRanges(v.coverage,start,end);const whole=v.size===0&&completed||v.coverage.length===1&&v.coverage[0][0]===0&&v.coverage[0][1]===v.size-1;
    const status=whole?'concluido':completed?'parcial':'inconclusivo';if(v.audit.status==='concluido'||(v.audit.status==='parcial'&&status==='inconclusivo'))return;if(v.audit.status===status)return;const final={copia_id:v.id,situacao:status,concluido_em:whole?(v.audit.completedAt||new Date().toISOString()):null};await log.consolidarResultado(final);v.audit.status=status;if(whole)v.audit.completedAt=final.concluido_em;});}}
  }catch(e){if(stream?.body)stream.body.destroy();if(j&&!(e instanceof HttpError)&&!res.headersSent)throw Object.assign(new HttpError(503,'audit_unavailable','Nao foi possivel confirmar a rastreabilidade.'),{cause:e});throw e;}
  finally{req.removeListener('aborted',abort);res.removeListener('close',abort);if(j)jobs.active.set(j.id,Math.max(0,(jobs.active.get(j.id)||0)-1));}
 }
 async function handleRequest(req,res){requests++;const started=Date.now();let route='other';try{const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/health'){route='health';if(req.method!=='GET')throw new HttpError(405,'method_not_allowed','Use GET.');return sendJson(res,200,{status:'ok',service:'fl-portal-files'});}
  if(url.pathname==='/ready'){route='ready';return sendJson(res,registry.names().length?log.healthy?200:503:503,{status:log.healthy?'ready':'log_degraded',sources:registry.names().length,worker:true,log:log.healthy});}
  if(url.pathname==='/metrics'||url.pathname==='/active-streams'){route='admin';const supplied=String(req.headers['x-files-admin-token']||'');if(!cfg.adminToken||supplied.length!==cfg.adminToken.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(cfg.adminToken)))throw new HttpError(401,'invalid_admin','Administracao nao autorizada.');if(url.pathname==='/active-streams')return sendJson(res,200,{active:active.size,transfers:[...active.values()]});res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'});return res.end(`files_requests_total ${requests}\nfiles_bytes_sent_total ${bytes}\nfiles_active_streams ${active.size}\nfiles_jobs ${jobs.items.size}\nfiles_rss_bytes ${process.memoryUsage().rss}\nfiles_log_healthy ${Number(log.healthy)}\n`);}
  if(url.pathname==='/v1/jobs'&&req.method==='POST'){route='prepare';const raw=await body(req);const c=internal(req,'prepare',raw);let input;try{input=JSON.parse(raw);}catch{throw new HttpError(400,'invalid_json','JSON invalido.');}return sendJson(res,202,await jobs.submit(input,req.headers['idempotency-key'],c.sub));}
  const match=/^\/v1\/jobs\/([a-f0-9-]{36})$/.exec(url.pathname);if(match&&req.method==='GET'){route='status';const c=internal(req,'status');const j=await jobs.get(match[1],c.sub);if(!j||c.job_id!==j.id||String(c.usuario_id)!==String(j.params.usuario_id)||String(c.unidade_id)!==String(j.params.unidade_id))throw new HttpError(404,'job_not_found','Pedido nao encontrado.');return sendJson(res,200,jobs.public(j));}
  if(url.pathname==='/files'||url.pathname.startsWith('/files/')){route='files';if(!['GET','HEAD'].includes(req.method))throw new HttpError(405,'method_not_allowed','Use GET ou HEAD.');return await deliver(req,res,url);}
  throw new HttpError(404,'not_found','Rota nao encontrada.');
 }catch(e){if(res.headersSent){res.destroy();return;}let status=e.statusCode||500;if(e.code==='ENOENT')status=404;if(status>=500)res.setHeader('X-Files-Error-ID',reportFailure('request_'+route,e));if(status===416&&Number.isFinite(e.size))res.setHeader('Content-Range','bytes */'+e.size);sendError(res,status,status>=500?'service_unavailable':e.code||'invalid_request',status>=500?'Nao foi possivel concluir a operacao.':e.message);}
 finally{if(route!=='health')console.log(JSON.stringify({event:'request_finished',route,method:req.method,status:res.statusCode,duration_ms:Date.now()-started}));}}
 const pendingOperations = new Set();
 function track(operation) {
    pendingOperations.add(operation);
    operation.then(() => pendingOperations.delete(operation), () => pendingOperations.delete(operation));
    return operation;
 }
 const server = http.createServer((req, res) => {
    track(handleRequest(req, res)).catch(error => {
        reportFailure('request_finalize', error);
        if (!res.destroyed) res.destroy();
    });
 });
 server.requestTimeout=30*60*1000;server.headersTimeout=65000;
 const timer=setInterval(()=>{track(Promise.all([jobs.cleanup(),log.replay()])).catch(()=>console.error(JSON.stringify({event:'maintenance_failed'})));},30000);timer.unref();
 return {server,jobs,log,async close(){clearInterval(timer);server.closeAllConnections();await new Promise(r=>server.close(r));await Promise.allSettled([...pendingOperations]);await jobs.close();await log.fechar();}};
}
if(require.main===module){let stage='configuration';(async()=>{const cfg=loadConfig();stage='application';const app=await createApplication(cfg);app.server.listen(cfg.port,cfg.host,()=>console.log(JSON.stringify({service:'fl-portal-files',event:'started',port:cfg.port})));let closing=false;for(const s of ['SIGTERM','SIGINT'])process.on(s,async()=>{if(closing)return;closing=true;await app.close();process.exit(0);});})().catch(e=>{console.error(JSON.stringify({event:'startup_failed',stage,message:stage==='configuration'?(e instanceof SyntaxError?'Formato invalido no .env.':e.message):'Verifique configuracao, volumes e coordenador.',...(e.code?{code:e.code}:{})}));process.exit(1);});}
module.exports={createApplication,mergeRanges};
