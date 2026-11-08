'use strict';
const fs = require('node:fs');
const path = require('node:path');
function dotenv(env) {
  const p=path.resolve('.env'); if(!fs.existsSync(p))return env;
  for(const l of fs.readFileSync(p,'utf8').split(/\r?\n/)) {
    const m=l.match(/^([A-Z][A-Z0-9_]*)=(.*)$/); if(!m||env[m[1]]!==undefined)continue;
    let v=m[2].trim(); if(v[0]==="'"&&v.at(-1)==="'")v=v.slice(1,-1).replace(/\\'/g,"'");else if(v[0]==='"'&&v.at(-1)==='"')v=JSON.parse(v);
    env[m[1]]=v;
  } return env;
}
function loadConfig(input=process.env) {
  const e=dotenv({...input});
  const num=(n,d,min=1,max=Number.MAX_SAFE_INTEGER)=>{const v=Number(e[n]||d);if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('Configuracao numerica invalida: '+n);return v;};
  const secret=n=>{const v=e[n]||'';if(Buffer.byteLength(v)<32||/change-me|replace-me/.test(v))throw Error(n+' requer segredo proprio com pelo menos 32 bytes.');return v;};
  const admin=e.FILES_ADMIN_TOKEN?secret('FILES_ADMIN_TOKEN'):'';
  const download=secret('FILES_JWT_SECRET'), internal=secret('FILES_INTERNAL_JWT_SECRET'), fingerprint=secret('FILES_IDEMPOTENCY_HMAC_KEY');
  if(new Set([download,internal,fingerprint]).size!==3)throw Error('Segredos de download, API e idempotencia devem ser distintos.');
  let storages;
  try{storages=JSON.parse(e.FILES_STORAGES_JSON||'{}');}catch{throw Error('FILES_STORAGES_JSON deve conter JSON valido.');}
  if(!storages||Array.isArray(storages)||typeof storages!=='object'||storages.copies)throw Error('Aliases de origem invalidos. copies e reservado.');
  const root=path.resolve(e.FILES_DATA_ROOT||'/var/lib/portal-files');
  const backend=e.FILES_LOG_BACKEND||'postgres'; if(!['postgres','file'].includes(backend))throw Error('Adaptador de log desconhecido.');
  const log={backend,databaseUrl:e.FILES_LOG_DATABASE_URL||'',poolMax:num('FILES_LOG_POOL_MAX',4),timeoutMs:num('FILES_LOG_TIMEOUT_MS',5000),ssl:e.FILES_LOG_SSL==='true',ca:e.FILES_LOG_CA_FILE?fs.readFileSync(e.FILES_LOG_CA_FILE,'utf8'):undefined};
  if(backend==='postgres'&&!log.databaseUrl)throw Error('FILES_LOG_DATABASE_URL obrigatorio.');
  return {port:num('PORT',3010,1,65535),host:e.FILES_BIND||'0.0.0.0',root,log,
    jwt:{secret:download,issuer:e.FILES_TOKEN_ISSUER||'fl-portal',audience:e.FILES_TOKEN_AUDIENCE||'fl-portal-files',maxTtl:num('FILES_TOKEN_MAX_TTL_SECONDS',600)},
    internalJwt:{secret:internal,issuer:e.FILES_TOKEN_ISSUER||'fl-portal',audience:e.FILES_INTERNAL_TOKEN_AUDIENCE||'fl-portal-files-api',maxTtl:120}, fingerprint,
    stateDir:path.resolve(e.FILES_STATE_DIR||path.join(root,'state')),copyDir:path.resolve(e.FILES_COPY_ROOT||path.join(root,'copies')),workDir:path.resolve(e.FILES_WORK_DIR||path.join(root,'work')),outboxDir:path.resolve(e.FILES_OUTBOX_DIR||path.join(root,'outbox')),auditDir:path.resolve(e.FILES_LOG_FILE_DIR||path.join(root,'audit')),
    adminToken:admin, storages,
    maxInput:num('FILES_MAX_INPUT_BYTES',64*1024*1024),maxExpanded:num('FILES_MAX_EXPANDED_BYTES',256*1024*1024),maxEntries:num('FILES_MAX_ZIP_ENTRIES',10000),maxOutput:num('FILES_MAX_OUTPUT_BYTES',128*1024*1024),
    jobTimeout:num('FILES_JOB_TIMEOUT_SECONDS',180)*1000,passwordTtl:num('FILES_PASSWORD_TTL_SECONDS',300)*1000,retention:num('FILES_RETENTION_SECONDS',3600)*1000,queueMax:num('FILES_QUEUE_MAX_JOBS',100),maxJobs:num('FILES_MAX_RETAINED_JOBS',10000),
    javaHeap:num('FILES_JAVA_MAX_HEAP_MB',256),javaJar:e.FILES_POI_JAR||'/opt/portal-files/poi-helper.jar',
    office:{totalTimeout:num('FILES_OFFICE_TOTAL_TIMEOUT_SECONDS',210),enabled:e.FILES_OFFICE_ENABLED==='true',formats:(e.FILES_OFFICE_FORMATS||'doc,xls').split(',').map(v=>v.trim()).filter(Boolean),exchange:e.FILES_OFFICE_EXCHANGE_DIR||'/var/lib/office-exchange',validateGeneratedFiles:e.FILES_VALIDATE_GENERATED_FILES!=='false',validateVisual:e.FILES_VALIDATE_GENERATED_FILES_VISUAL!=='false',timeoutBase:num('FILES_OFFICE_TIMEOUT_BASE_SECONDS',30),timeoutPerMiB:num('FILES_OFFICE_TIMEOUT_PER_MIB_SECONDS',3),timeoutMin:num('FILES_OFFICE_TIMEOUT_MIN_SECONDS',45),timeoutMax:num('FILES_OFFICE_TIMEOUT_MAX_SECONDS',180),queueTimeout:num('FILES_OFFICE_QUEUE_TIMEOUT_SECONDS',60)},
    fetchTimeout:num('FILES_STORAGE_TIMEOUT_SECONDS',60)*1000,
    cache:{disabled:e.DISABLE_STORAGE_CACHE==='true',googlePathTtlMs:num('GOOGLE_PATH_CACHE_TTL_SECONDS',300,0)*1000,googleMetadataTtlMs:num('GOOGLE_METADATA_CACHE_TTL_SECONDS',60,0)*1000}
  };
}
module.exports={loadConfig,dotenv};
