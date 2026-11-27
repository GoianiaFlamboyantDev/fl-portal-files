'use strict';
const crypto=require('node:crypto');
const base64UrlEncode=v=>Buffer.from(v).toString('base64url');
function signMediaToken(payload,cfg) {const a=base64UrlEncode(JSON.stringify({alg:'HS256',typ:'JWT'}))+'.'+base64UrlEncode(JSON.stringify(payload));return a+'.'+crypto.createHmac('sha256',cfg.secret).update(a).digest('base64url');}
function verifyMediaToken(token,cfg) {
  if(typeof token!=='string'||token.length>16384)throw Error('JWT invalido');
  const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw Error('JWT invalido');
  const [a,b,s]=parts;const expected=crypto.createHmac('sha256',cfg.secret).update(a+'.'+b).digest();const actual=Buffer.from(s,'base64url');
  if(actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))throw Error('Assinatura invalida');
  const h=JSON.parse(Buffer.from(a,'base64url')),p=JSON.parse(Buffer.from(b,'base64url'));const now=Math.floor(Date.now()/1000);
  if(h.alg!=='HS256'||h.typ!=='JWT'||!p||Array.isArray(p)||p.iss!==cfg.issuer||p.aud!==cfg.audience||!Number.isSafeInteger(p.iat)||!Number.isSafeInteger(p.exp)||p.iat>now+5||p.exp<=now||p.exp<=p.iat||p.exp-p.iat>cfg.maxTtl||typeof p.sub!=='string'||!p.sub||typeof p.jti!=='string'||!p.jti||p.jti.length>200||(p.nbf!==undefined&&(!Number.isSafeInteger(p.nbf)||p.nbf>now)))throw Error('Claims JWT invalidos');
  return p;
}
module.exports={signMediaToken,verifyMediaToken,base64UrlEncode};
