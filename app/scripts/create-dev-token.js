'use strict';
const {loadConfig}=require('../src/config/env'),{signMediaToken}=require('../src/utils/jwt');
const crypto=require('node:crypto'),fs=require('node:fs');
const cfg=loadConfig(),now=Math.floor(Date.now()/1000);const file=process.argv[2];
const p=file?JSON.parse(fs.readFileSync(file,'utf8')):{sub:'dev',security_level:1,scope:'original',storage:Object.keys(cfg.storages)[0],path:'sample.bin',unidade_id:0,arquivo_pasta_id:'0',policy_version:'dev',filename:'sample.bin',mime:'application/octet-stream',disposition:'attachment',code:'dev'};
console.log(signMediaToken({...p,iss:cfg.jwt.issuer,aud:cfg.jwt.audience,iat:now,exp:Math.min(p.expires_at||now+300,now+300),jti:crypto.randomUUID()},cfg.jwt));
