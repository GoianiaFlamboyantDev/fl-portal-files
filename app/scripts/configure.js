'use strict';
// Run on the deployment host. Never prints credentials or copies secrets from media.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const args=process.argv.slice(2),opts={};for(let i=0;i<args.length;i++){const k=args[i];if(!k.startsWith('--'))throw Error('Argumento invalido');opts[k.slice(2)]=args[i+1]?.startsWith('--')?true:args[++i]||true;}
const root=path.resolve(__dirname,'../..'),file=path.join(root,'.env');
function parse(s){const o={};for(const l of s.split(/\r?\n/)){const m=l.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);if(!m)continue;let v=m[2].trim();if((v.startsWith("'")&&v.endsWith("'"))||(v.startsWith('"')&&v.endsWith('"')))v=v[0]==="'"?v.slice(1,-1).replace(/\\'/g,"'"):JSON.parse(v);o[m[1]]=v;}return o;}
const prior=fs.existsSync(file)?parse(fs.readFileSync(file,'utf8')):{};const env=parse(fs.readFileSync(path.join(root,'.env.example'),'utf8'));
for(const k of Object.keys(env))if(prior[k]!==undefined)env[k]=prior[k];
// Preserve additional files-specific configuration and operational options.
for(const k of Object.keys(prior))if(/^(FILES_|GOOGLE_|DISABLE_STORAGE_CACHE$|NOFILE_|LOG_|CODE_UPDATE_)/.test(k))env[k]=prior[k];
if(prior.MEDIA_STORAGES_JSON&&!prior.FILES_STORAGES_JSON)env.FILES_STORAGES_JSON=prior.MEDIA_STORAGES_JSON;
for(const k of ['ALIAS_SRV_NEXTCLOUD','ALIAS_SRV_SYNOLOGY','ALIAS_SRV_PORTAL','ALIAS_SRV_DB_PORTAL'])if(prior[k])env[k]=prior[k];
for(const k of ['FILES_JWT_SECRET','FILES_INTERNAL_JWT_SECRET','FILES_IDEMPOTENCY_HMAC_KEY','FILES_ADMIN_TOKEN'])if(!env[k]||/replace-me|change-me/.test(env[k]))env[k]=crypto.randomBytes(32).toString('hex');
env.COMPOSE_PROJECT_NAME='fl-portal-files';
env.FILES_LOG_BACKEND=process.env.FILES_LOG_BACKEND||prior.FILES_LOG_BACKEND||'postgres';
env.FILES_LOG_DATABASE_URL=process.env.FILES_LOG_DATABASE_URL||prior.FILES_LOG_DATABASE_URL||'';
if(opts['api-url']){if(!String(opts['api-url']).startsWith('https://'))throw Error('API requer https://');env.FILES_SERVICE_API_URL=opts['api-url'];}
if(opts['public-url'])env.FILES_SERVICE_URL=opts['public-url'];
if(opts['php-private']&&(!env.FILES_SERVICE_API_URL||!env.FILES_SERVICE_URL))throw Error('Informe --api-url e --public-url.');
if(opts['php-private']&&env.FILES_LOG_BACKEND==='postgres'&&!env.FILES_LOG_DATABASE_URL)throw Error('Configure FILES_LOG_DATABASE_URL antes de habilitar o PHP.');
// Preserve a private backup before replacing the inherited environment.
if(fs.existsSync(file)){const backup=file+'.backup-'+Date.now();fs.copyFileSync(file,backup);fs.chmodSync(backup,0o600);}
const quote=v=>"'"+String(v).replace(/'/g,"\\'")+"'";
fs.writeFileSync(file,Object.entries(env).map(([k,v])=>k+'='+quote(v)).join('\n')+'\n',{mode:0o600});fs.chmodSync(file,0o600);
if(opts['php-private']){
 const p=path.resolve(opts['php-private']);if(fs.existsSync(p)&&!opts.force)throw Error('Config PHP ja existe; use --force apos revisar.');
 const esc=v=>"'"+String(v).replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'";
 const values={enabled:true,url:env.FILES_SERVICE_URL,api_url:env.FILES_SERVICE_API_URL,jwt_secret:env.FILES_JWT_SECRET,internal_jwt_secret:env.FILES_INTERNAL_JWT_SECRET,...(opts['ca-file']?{ca_file:opts['ca-file']}:{})};
 fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,'<?php\n// Segredos privados; nao versionar.\nreturn [\n'+Object.entries(values).map(([k,v])=>'    '+esc(k)+' => '+(v===true?'true':esc(v))+',').join('\n')+'\n];\n',{mode:0o640});
}
console.log('Configuracao files salva com segredos proprios. Banco de log: '+(env.FILES_LOG_DATABASE_URL?'configurado':'PENDENTE (ou escolha explicitamente FILES_LOG_BACKEND=file).'));
