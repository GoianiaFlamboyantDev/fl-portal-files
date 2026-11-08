'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const AdmZip=require('adm-zip'),{parse}=require('../src/documents/ooxml');
const {loadConfig}=require('../src/config/env'),{createApplication}=require('../src/server'),{signMediaToken}=require('../src/utils/jwt'),{FileLog}=require('../src/audit/adapters/file'),{parseRange}=require('../src/storage/local');
function fixture(type='docx'){const z=new AdmZip();z.addFile('[Content_Types].xml',Buffer.from('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>'));z.addFile('_rels/.rels',Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'));z.addFile({docx:'word/document.xml',pptx:'ppt/presentation.xml',xlsx:'xl/workbook.xml'}[type],Buffer.from('<content>Conteúdo original — sem alterações</content>'));z.addFile('media/opaque.bin',crypto.randomBytes(96));return z.toBuffer();}
function config(root){return loadConfig({FILES_JWT_SECRET:'d'.repeat(40),FILES_INTERNAL_JWT_SECRET:'i'.repeat(40),FILES_IDEMPOTENCY_HMAC_KEY:'h'.repeat(40),FILES_DATA_ROOT:root,FILES_LOG_BACKEND:'file',FILES_STORAGES_JSON:JSON.stringify({local:{type:'local',root:path.join(root,'origin')}}),FILES_ADMIN_TOKEN:'a'.repeat(40)});}
function jwt(p,c){const now=Math.floor(Date.now()/1000);return signMediaToken({iss:c.issuer,aud:c.audience,iat:now,exp:now+60,jti:crypto.randomUUID(),...p},c);}
const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
async function setup(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'files-test-'));const cfg=config(root);await fs.mkdir(path.join(root,'origin'));const app=await createApplication(cfg);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;t.after(async()=>{await app.close();await fs.rm(root,{recursive:true,force:true});});return {root,cfg,app,base};}
function originalToken(cfg,p={}){return jwt({sub:'1',security_level:1,scope:'original',storage:'local',path:'sample.bin',unidade_id:1,arquivo_pasta_id:'1',policy_version:'v1',filename:'sample.bin',mime:'application/octet-stream',disposition:'attachment',code:'sample',...p},cfg.jwt);}
async function post(base,cfg,p,token){const raw=JSON.stringify(p);return fetch(base+'/v1/jobs',{method:'POST',body:raw,headers:{'Content-Type':'application/json','Idempotency-Key':p.request_id,Authorization:'Bearer '+(token||jwt({sub:'portal',scope:'prepare',body_sha256:crypto.createHash('sha256').update(raw).digest('hex')},cfg.internalJwt))}});}
function payload(level=2){return {request_id:crypto.randomUUID(),code:'example',arquivo_id:'99',usuario_id:7,unidade_id:1,arquivo_pasta_id:'4',arquivo_versao:'0',policy_version:'policy',security_level:level,source:{storage:'local',path:'source.docx'},filename:'exemplo.docx',mime,...(level>=3?{password:'Senha-Correta-123!'}:{})};}
async function ready(app,id){for(let i=0;i<300;i++){const j=await app.jobs.get(id);if(['ready','failed','awaiting_password'].includes(j.status))return j;await new Promise(r=>setTimeout(r,20));}throw Error('Worker timeout');}
function copyToken(cfg,j){return jwt({...j.params,sub:String(j.params.usuario_id),scope:'copy',copy_id:j.id,storage:'copies',path:j.id+'/'+j.params.filename,disposition:'attachment'},cfg.jwt);}
test('Range: sufixo, aberto, clamp, inválidos e vazio',()=>{assert.deepEqual(parseRange('bytes=2-999',10),{start:2,end:9});assert.deepEqual(parseRange('bytes=-2',10),{start:8,end:9});assert.deepEqual(parseRange('bytes=3-',10),{start:3,end:9});for(const r of ['bytes=-0','bytes=0-1,2-3','bytes=10-','bytes=4-2'])assert.throws(()=>parseRange(r,10),e=>e.statusCode===416);assert.throws(()=>parseRange('bytes=0-',0));});
test('nível 1: stream/HEAD/Range/If-Range, JWT e contenção de symlink',async t=>{const {root,cfg,app,base}=await setup(t);const data=crypto.randomBytes(1024*1024);await fs.writeFile(path.join(root,'origin/sample.bin'),data);const token=originalToken(cfg),url=base+'/files/'+token;let r=await fetch(url,{method:'HEAD'});assert.equal(r.status,200);assert.equal(r.headers.get('content-length'),String(data.length));const etag=r.headers.get('etag');assert.equal((await r.arrayBuffer()).byteLength,0);r=await fetch(url,{headers:{Range:'bytes=0-3'}});assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),data.subarray(0,4));r=await fetch(url,{headers:{Range:'bytes=-2','If-Range':etag}});assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),data.subarray(-2));r=await fetch(url,{headers:{Range:'bytes=0-3','If-Range':'"different"'}});assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),data);r=await fetch(url,{headers:{Range:'bytes=99999999-'}});assert.equal(r.status,416);assert.equal(r.headers.get('content-range'),'bytes */'+data.length);assert.equal((await fetch(base+'/files/'+token.slice(0,-3)+'bad')).status,401);await fs.writeFile(path.join(root,'private'),'private');await fs.symlink(path.join(root,'private'),path.join(root,'origin/link'));assert.equal((await fetch(base+'/files/'+originalToken(cfg,{path:'link'}))).status,404);assert.equal(app.jobs.items.size,0);assert.equal((await fs.readdir(cfg.auditDir).catch(()=>[])).length,0);});
test('níveis 2/3/4: preparação, preservação, criptografia, idempotência, Range e log único',async t=>{const {root,cfg,app,base}=await setup(t);const source=fixture();await fs.writeFile(path.join(root,'origin/source.docx'),source);
 for(const level of [2,3,4]){const p=payload(level);const r=await post(base,cfg,p);assert.equal(r.status,202);const created=await r.json();assert.ok(created.copy_id);const again=await post(base,cfg,p);assert.equal((await again.json()).copy_id,created.copy_id);const conflict=await post(base,cfg,{...p,arquivo_id:'100'});assert.equal(conflict.status,409);const j=await ready(app,created.copy_id);assert.equal(j.status,'ready',JSON.stringify(j));const token=copyToken(cfg,j);const url=base+'/files/'+token;
 assert.equal((await fetch(url,{method:'HEAD'})).status,200);assert.equal((await fs.readdir(cfg.auditDir).catch(()=>[])).length,level===2?0:level-2);
 const out=await fetch(url);assert.equal(out.status,200);const actual=Buffer.from(await out.arrayBuffer());let unwrapped=actual;if(level>=3){unwrapped=Buffer.from(await require('officecrypto-tool').decrypt(actual,{password:p.password}));await assert.rejects(()=>require('officecrypto-tool').decrypt(actual,{password:'wrong'}));}const z=new AdmZip(unwrapped),orig=new AdmZip(source);assert.deepEqual(z.readFile('word/document.xml'),orig.readFile('word/document.xml'));assert.deepEqual(z.readFile('media/opaque.bin'),orig.readFile('media/opaque.bin'));assert.equal(parse(z.readFile('docProps/custom.xml')).getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes','lpwstr')[0].textContent,j.id);
 await new Promise(r=>setTimeout(r,50));let partial=await fetch(url,{headers:{Range:'bytes=0-10'}});assert.equal(partial.status,206);await partial.arrayBuffer();await new Promise(r=>setTimeout(r,50));const log=JSON.parse(await fs.readFile(path.join(cfg.auditDir,j.id+'.json')));assert.equal(log.situacao,'concluido');assert.equal(log.arquivo_original_hash,crypto.createHash('sha256').update(source).digest('hex'));assert.equal(log.arquivo_baixado_hash,crypto.createHash('sha256').update(actual).digest('hex'));
 assert.equal((await fetch(base+'/files/'+copyToken(cfg,{...j,params:{...j.params,usuario_id:8}}))).status,403);
 const state=await fs.readFile(app.jobs.file(j.id),'utf8');assert.ok(!state.includes('Senha-Correta'));assert.ok(!state.includes('"password"'));
 }
 assert.equal((await fs.readdir(cfg.auditDir)).length,3);
});
test('API: assinatura do corpo, replay, audiência, senha/nível e path inválidos',async t=>{const {cfg,base}=await setup(t);const p=payload(2),raw=JSON.stringify(p);const token=jwt({sub:'portal',scope:'prepare',body_sha256:crypto.createHash('sha256').update(raw).digest('hex')},cfg.internalJwt);assert.equal((await post(base,cfg,p,token)).status,202);assert.equal((await post(base,cfg,p,token)).status,409);assert.equal((await post(base,cfg,{...p,request_id:crypto.randomUUID()},token)).status,401);assert.equal((await post(base,cfg,{...p,password:'notallowed',request_id:crypto.randomUUID()})).status,400);assert.equal((await post(base,cfg,{...p,security_level:4,password:'',request_id:crypto.randomUUID()})).status,400);assert.equal((await post(base,cfg,{...p,filename:'../evil.docx',request_id:crypto.randomUUID()})).status,400);assert.equal((await post(base,cfg,{...p,source:{storage:'local',path:'../private'},request_id:crypto.randomUUID()})).status,400);assert.equal((await fetch(base+'/files/'+token)).status,401);});
test('gravador de arquivo: conflito de identidade e estado monotônico',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'files-audit-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const a=new FileLog(dir),id=crypto.randomUUID(),r={copia_id:id,arquivo_id:'1',usuario_id:7,nivel_seguranca:4,arquivo_versao:'1',arquivo_original_hash:'a'.repeat(64),arquivo_baixado_hash:'b'.repeat(64),iniciado_em:new Date().toISOString()};await a.registrarInicio(r);await a.registrarInicio(r);await assert.rejects(()=>a.registrarInicio({...r,usuario_id:8}));const time=new Date().toISOString();await a.consolidarResultado({copia_id:id,situacao:'concluido',concluido_em:time});await a.consolidarResultado({copia_id:id,situacao:'parcial'});const row=JSON.parse(await fs.readFile(path.join(dir,id+'.json')));assert.equal(row.situacao,'concluido');assert.equal(row.concluido_em,time);});
module.exports={fixture,config,payload,jwt};

test('pasta global permite identificação; criptografia exige unidade real',()=>{
 const {validateRequest}=require('../src/jobs/manager');const registry={get:n=>n==='local'?{}:null};
 assert.equal(validateRequest({...payload(2),unidade_id:0},registry).unidade_id,0);
 assert.throws(()=>validateRequest({...payload(3),unidade_id:0},registry),e=>e.statusCode===400);
});

// POI is mandatory in the production image. Local hosts can provide FILES_POI_JAR.
test('originais criptografados: identificacao externa, senha e ciphertext preservados em 2/3/4', {skip: !process.env.FILES_POI_JAR}, async t=>{
 const {root,cfg,app,base}=await setup(t);cfg.javaJar=process.env.FILES_POI_JAR;
 const office=require('officecrypto-tool'),CFB=require('cfb');
 for(const ext of ['docx','pptx','xlsx']){
  const plain=fixture(ext),source=office.encrypt(plain,{password:'Original-Only-Secret'});
  await fs.writeFile(path.join(root,'origin/source.docx'),source);
  for(const level of [2,3,4]){
   const p={...payload(level),filename:'original.'+ext,mime:{docx:mime,pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}[ext]};delete p.password;
   const r=await post(base,cfg,p);assert.equal(r.status,202);const j=await ready(app,(await r.json()).copy_id);assert.equal(j.status,'ready',JSON.stringify(j));
   const pub=app.jobs.public(j);assert.equal(pub.security_level,2);assert.equal(pub.requested_security_level,level);assert.equal(pub.source_encrypted,true);
   const out=await fetch(base+'/files/'+jwt({...j.params,security_level:2,sub:String(j.params.usuario_id),scope:'copy',copy_id:j.id,storage:'copies',path:j.id+'/'+j.params.filename,disposition:'attachment'},cfg.jwt));assert.equal(out.status,200);
   const b=Buffer.from(await out.arrayBuffer());assert.equal(office.isEncrypted(b),true);assert.deepEqual(Buffer.from(await office.decrypt(b,{password:'Original-Only-Secret'})),plain);await assert.rejects(()=>office.decrypt(b,{password:'Senha-Correta-123!'}));
   const before=CFB.read(source,{type:'buffer'}),after=CFB.read(b,{type:'buffer'});
   for(let i=0;i<before.FileIndex.length;i++){const entry=before.FileIndex[i];if(entry.type===2 && entry.name!=='\u0005DocumentSummaryInformation')assert.deepEqual(Buffer.from(CFB.find(after,before.FullPaths[i]).content),Buffer.from(entry.content));}
   assert.ok(CFB.find(after,'\u0005DocumentSummaryInformation'));assert.notEqual(j.originalHash,j.sha256);
   await new Promise(r=>setTimeout(r,30));const log=JSON.parse(await fs.readFile(path.join(cfg.auditDir,j.id+'.json')));assert.equal(log.nivel_seguranca,2);
  }
 }
});
test('sem senha de origem: 3/4 aguardam credencial e retomam a mesma intencao',async t=>{
 const {root,app,cfg,base}=await setup(t);await fs.writeFile(path.join(root,'origin/source.docx'),fixture());
 const p=payload(4),noPassword={...p};delete noPassword.password;const initial=await post(base,cfg,noPassword);const id=(await initial.json()).copy_id;
 assert.equal((await ready(app,id)).status,'awaiting_password');const resend=await post(base,cfg,p);assert.equal(resend.status,202);assert.equal((await resend.json()).copy_id,id);assert.equal((await ready(app,id)).status,'ready');
 const altered=await post(base,cfg,{...p,password:'Different'});assert.equal(altered.status,409);
});

test('sem senha configurada: aviso TXT autenticado por stream, sem log de entrega documental',async t=>{
 const {root,cfg,app,base}=await setup(t);await fs.writeFile(path.join(root,'origin/source.docx'),fixture());
 const p={...payload(4),password_notice_allowed:true};delete p.password;
 const created=await post(base,cfg,p);assert.equal(created.status,202);const j=await ready(app,(await created.json()).copy_id);
 assert.equal(j.status,'ready');const pub=app.jobs.public(j);assert.equal(pub.password_notice,true);assert.equal(pub.security_level,2);assert.equal(pub.filename,'aviso-protecao-arquivo.txt');assert.equal(pub.mime,'text/plain');
 const token=jwt({...pub,sub:'7',scope:'copy',disposition:'attachment'},cfg.jwt);
 const response=await fetch(base+'/files/'+token);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^text\/plain/);assert.match(response.headers.get('content-disposition'),/aviso-protecao-arquivo.txt/);
 assert.equal(await response.text(),'É preciso definir uma senha para proteção dos arquivos desta Unidade. Procure o Administrador da Unidade para que ele possa orientá-lo.\n');
 assert.equal((await fs.readdir(cfg.auditDir).catch(()=>[])).length,0);assert.equal(j.audit.started,undefined);
});
